using FluentValidation;
using Helpdesk.Application.Abstractions;
using Helpdesk.Application.Common;
using Helpdesk.Domain.Entities;
using Helpdesk.Domain.Enums;

namespace Helpdesk.Application.Authentication;

public sealed class AuthService(
    IUserRepository users,
    IRefreshTokenRepository refreshTokens,
    IUnitOfWork unitOfWork,
    IPasswordHasher passwordHasher,
    IAccessTokenIssuer accessTokenIssuer,
    IRefreshTokenIssuer refreshTokenIssuer,
    IValidator<RegisterRequest> registerValidator,
    IValidator<LoginRequest> loginValidator,
    IValidator<RefreshTokenRequest> refreshTokenValidator,
    RefreshTokenReusePolicy reusePolicy,
    TimeProvider timeProvider)
{
    public async Task<UserResponse> RegisterAsync(RegisterRequest request, CancellationToken cancellationToken)
    {
        await registerValidator.ValidateAndThrowAsync(request, cancellationToken);

        var email = NormalizeEmail(request.Email);
        if (await users.EmailExistsAsync(email, cancellationToken))
        {
            throw new EmailAlreadyRegisteredException();
        }

        // Public registration always creates a Client; staff accounts are created by an admin.
        var user = new User(request.Name, email, passwordHasher.Hash(request.Password), UserRole.Client);
        users.Add(user);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return new UserResponse(user.Id, user.Name, user.Email, user.Role.ToString());
    }

    public async Task<AuthTokensResponse> LoginAsync(LoginRequest request, CancellationToken cancellationToken)
    {
        await loginValidator.ValidateAndThrowAsync(request, cancellationToken);

        var user = await users.GetByEmailAsync(NormalizeEmail(request.Email), cancellationToken);
        if (user is null)
        {
            passwordHasher.SimulateVerification(request.Password);
            throw new InvalidCredentialsException();
        }

        // The password is checked before IsActive so every rejection costs the same hashing time.
        var verification = passwordHasher.Verify(user.PasswordHash, request.Password);
        if (verification == PasswordVerification.Failed || !user.IsActive)
        {
            throw new InvalidCredentialsException();
        }

        if (verification == PasswordVerification.SuccessRehashNeeded)
        {
            user.ChangePasswordHash(passwordHasher.Hash(request.Password));
        }

        var now = timeProvider.GetUtcNow();
        var refreshToken = refreshTokenIssuer.Issue(user.Id, now);
        refreshTokens.Add(refreshToken.Entity);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return CreateTokensResponse(user, refreshToken, now);
    }

    public async Task<AuthTokensResponse> RefreshAsync(RefreshTokenRequest request, CancellationToken cancellationToken)
    {
        await refreshTokenValidator.ValidateAndThrowAsync(request, cancellationToken);

        var now = timeProvider.GetUtcNow();
        var storedToken = await refreshTokens.GetByHashAsync(refreshTokenIssuer.Hash(request.RefreshToken), cancellationToken)
            ?? throw new InvalidRefreshTokenException();

        if (storedToken.RevokedAt is not null)
        {
            if (await GetUnusedSuccessorAsync(storedToken, now, cancellationToken) is { } successor)
            {
                return await ReplaceUnusedSuccessorAsync(successor, now, cancellationToken);
            }

            // A rotated token was presented again: it may have been stolen, so end every session of the user.
            await RevokeAllActiveTokensAsync(storedToken.UserId, now, cancellationToken);
            throw new InvalidRefreshTokenException();
        }

        if (!storedToken.IsActive(now))
        {
            throw new InvalidRefreshTokenException();
        }

        var user = await GetActiveUserAsync(storedToken.UserId, cancellationToken);
        var replacement = refreshTokenIssuer.Issue(user.Id, now);
        storedToken.Revoke(now, replacement.Entity.Id);
        await SaveReplacementAsync(replacement, cancellationToken);

        return CreateTokensResponse(user, replacement, now);
    }

    /// <summary>
    /// Idempotent: an unknown or already revoked token is ignored, so the caller learns nothing about it.
    /// </summary>
    public async Task LogoutAsync(RefreshTokenRequest request, CancellationToken cancellationToken)
    {
        await refreshTokenValidator.ValidateAndThrowAsync(request, cancellationToken);

        var storedToken = await refreshTokens.GetByHashAsync(refreshTokenIssuer.Hash(request.RefreshToken), cancellationToken);
        if (storedToken is null || storedToken.RevokedAt is not null)
        {
            return;
        }

        storedToken.Revoke(timeProvider.GetUtcNow());

        try
        {
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (ConcurrencyConflictException)
        {
            // Revoked or rotated concurrently; either way it can no longer be used.
        }
    }

    /// <summary>
    /// The successor of a token rotated within the grace period, if nobody has used it yet. A client that lost the
    /// rotation's response still holds the rotated token and may present it again.
    /// </summary>
    private async Task<RefreshToken?> GetUnusedSuccessorAsync(
        RefreshToken rotatedToken,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        if (!rotatedToken.WasRotatedWithin(reusePolicy.GracePeriod, now))
        {
            return null;
        }

        var successor = await refreshTokens.GetByIdAsync(rotatedToken.ReplacedByTokenId!.Value, cancellationToken);
        return successor is not null && successor.IsActive(now) ? successor : null;
    }

    // The unused successor is replaced instead of returned: only its hash is stored. It is revoked without a
    // replacement, so in the audit trail it looks like a logout, and presenting it later counts as reuse. The
    // rotated token keeps pointing at it, so a second retry finds it revoked and is reuse too.
    private async Task<AuthTokensResponse> ReplaceUnusedSuccessorAsync(
        RefreshToken successor,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var user = await GetActiveUserAsync(successor.UserId, cancellationToken);
        var replacement = refreshTokenIssuer.Issue(user.Id, now);
        successor.Revoke(now);
        await SaveReplacementAsync(replacement, cancellationToken);

        return CreateTokensResponse(user, replacement, now);
    }

    private async Task<User> GetActiveUserAsync(Guid userId, CancellationToken cancellationToken)
    {
        var user = await users.GetByIdAsync(userId, cancellationToken);
        return user is { IsActive: true } ? user : throw new InvalidRefreshTokenException();
    }

    private async Task SaveReplacementAsync(IssuedRefreshToken replacement, CancellationToken cancellationToken)
    {
        refreshTokens.Add(replacement.Entity);

        try
        {
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (ConcurrencyConflictException)
        {
            // Another request changed the token being replaced first. Rejecting is enough; it is not treated as
            // reuse, because two tabs refreshing at once is a legitimate race.
            throw new InvalidRefreshTokenException();
        }
    }

    private async Task RevokeAllActiveTokensAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        foreach (var token in await refreshTokens.GetActiveByUserAsync(userId, now, cancellationToken))
        {
            token.Revoke(now);
        }

        try
        {
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (ConcurrencyConflictException)
        {
            // Known limitation: the save is atomic, so if another request changes one of these tokens at the
            // same moment, none of them is revoked. The reused token is still rejected; no retry by design.
        }
    }

    private AuthTokensResponse CreateTokensResponse(User user, IssuedRefreshToken refreshToken, DateTimeOffset now)
    {
        var accessToken = accessTokenIssuer.Issue(user, now);
        return new AuthTokensResponse(
            accessToken.Value,
            accessToken.ExpiresAt,
            refreshToken.Token,
            refreshToken.Entity.ExpiresAt);
    }

    private static string NormalizeEmail(string email) => email.Trim().ToLowerInvariant();
}

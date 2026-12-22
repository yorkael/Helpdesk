namespace Helpdesk.Application.Authentication;

/// <param name="GracePeriod">
/// How long after a rotation the previous refresh token is still accepted once, while its successor is unused, so a
/// client that lost the response can retry. Past it, presenting the previous token revokes every session of the user.
/// </param>
public sealed record RefreshTokenReusePolicy(TimeSpan GracePeriod);

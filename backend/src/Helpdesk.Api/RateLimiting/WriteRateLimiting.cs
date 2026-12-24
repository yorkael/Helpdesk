using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Helpdesk.Infrastructure.Authentication;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace Helpdesk.Api.RateLimiting;

/// <summary>A token bucket per user: a burst of <see cref="TokenLimit"/> writes, then <see cref="TokensPerPeriod"/> more per period.</summary>
public sealed class WriteRateLimitOptions
{
    public const string SectionName = "RateLimiting:Writes";

    [Range(1, int.MaxValue)]
    public int TokenLimit { get; init; }

    [Range(1, int.MaxValue)]
    public int TokensPerPeriod { get; init; }

    [Range(1, int.MaxValue)]
    public int ReplenishmentPeriodSeconds { get; init; }
}

/// <summary>
/// Limits the endpoints that change data, per signed-in user. The limiter runs after authorization, so an anonymous
/// request (401) or a forbidden one (403) never reaches it and uses no quota. Counters live in this process's memory:
/// each instance of the API counts on its own, and a restart starts them again.
/// </summary>
public static class WriteRateLimiting
{
    public const string PolicyName = "writes";

    /// <summary>The partition of a request without a subject claim. It has the same limit as a user's.</summary>
    public const string AnonymousPartitionKey = "anonymous";

    public static IServiceCollection AddWriteRateLimiting(this IServiceCollection services)
    {
        services.AddOptions<WriteRateLimitOptions>()
            .BindConfiguration(WriteRateLimitOptions.SectionName)
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddRateLimiter(limiter =>
        {
            limiter.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            limiter.OnRejected = WriteRejectionAsync;
            limiter.AddPolicy(PolicyName, context => CreatePartition(
                context.User,
                context.RequestServices.GetRequiredService<IOptions<WriteRateLimitOptions>>().Value));
        });

        return services;
    }

    /// <summary>The access token's subject; a request without one shares the anonymous partition, never an unlimited one.</summary>
    public static string PartitionKeyFor(ClaimsPrincipal user) =>
        user.FindFirstValue(AccessTokenClaimTypes.Subject) is { Length: > 0 } subject ? subject : AnonymousPartitionKey;

    public static RateLimitPartition<string> CreatePartition(ClaimsPrincipal user, WriteRateLimitOptions options) =>
        RateLimitPartition.GetTokenBucketLimiter(PartitionKeyFor(user), _ => new TokenBucketRateLimiterOptions
        {
            TokenLimit = options.TokenLimit,
            TokensPerPeriod = options.TokensPerPeriod,
            ReplenishmentPeriod = TimeSpan.FromSeconds(options.ReplenishmentPeriodSeconds),
            QueueLimit = 0,
            AutoReplenishment = true
        });

    /// <summary>
    /// The longest wait for one more write. A partitioned token bucket refills gradually: RateLimitPartition turns
    /// AutoReplenishment off and the partitioned limiter adds tokens for the elapsed time every 100 ms, so a token
    /// comes back every period / tokens per period. The lease's own RetryAfter is a whole period, 10 times too long
    /// with the defaults (measured: 60 s announced, accepted again after about 5 s).
    /// </summary>
    public static int SecondsPerToken(WriteRateLimitOptions options) =>
        (int)Math.Ceiling((double)options.ReplenishmentPeriodSeconds / options.TokensPerPeriod);

    private static async ValueTask WriteRejectionAsync(OnRejectedContext context, CancellationToken cancellationToken)
    {
        var httpContext = context.HttpContext;
        var options = httpContext.RequestServices.GetRequiredService<IOptions<WriteRateLimitOptions>>().Value;
        var seconds = SecondsPerToken(options);
        httpContext.Response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);

        var problemDetailsService = httpContext.RequestServices.GetRequiredService<IProblemDetailsService>();
        await problemDetailsService.WriteAsync(new ProblemDetailsContext
        {
            HttpContext = httpContext,
            ProblemDetails =
            {
                Status = StatusCodes.Status429TooManyRequests,
                Detail = $"Too many changes in a short time. Try again in {seconds} seconds."
            }
        });
    }
}

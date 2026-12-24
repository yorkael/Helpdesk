using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.Extensions.Options;

namespace Helpdesk.Api.Authentication;

/// <summary>Whether anyone may create a client account through <c>POST /api/auth/register</c>.</summary>
public sealed class PublicRegistrationOptions
{
    public const string SectionName = "Auth";

    /// <summary>On unless turned off: local runs, the Docker stack and the tests register their users.</summary>
    public bool PublicRegistrationEnabled { get; init; } = true;
}

/// <summary>
/// Answers 404 when public registration is off. A resource filter runs before model binding, so a request with a
/// malformed body gets the same 404 instead of the 400 that [ApiController] would otherwise send first.
/// </summary>
public sealed class PublicRegistrationFilter(
    IOptions<PublicRegistrationOptions> options,
    ProblemDetailsFactory problemDetailsFactory) : IResourceFilter
{
    public void OnResourceExecuting(ResourceExecutingContext context)
    {
        if (options.Value.PublicRegistrationEnabled)
        {
            return;
        }

        var problem = problemDetailsFactory.CreateProblemDetails(context.HttpContext, StatusCodes.Status404NotFound);
        context.Result = new ObjectResult(problem)
        {
            StatusCode = StatusCodes.Status404NotFound,
            ContentTypes = { "application/problem+json" }
        };
    }

    public void OnResourceExecuted(ResourceExecutedContext context)
    {
    }
}

public static class PublicRegistrationSetup
{
    /// <summary>A value that is not a boolean stops the API at startup instead of at the first sign-up.</summary>
    public static IServiceCollection AddPublicRegistrationSwitch(this IServiceCollection services)
    {
        services.AddOptions<PublicRegistrationOptions>()
            .BindConfiguration(PublicRegistrationOptions.SectionName)
            .ValidateOnStart();
        services.AddScoped<PublicRegistrationFilter>();
        return services;
    }
}

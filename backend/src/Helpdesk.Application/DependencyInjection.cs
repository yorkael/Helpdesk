using FluentValidation;
using Helpdesk.Application.Agents;
using Helpdesk.Application.Authentication;
using Helpdesk.Application.Categories;
using Helpdesk.Application.Demo;
using Helpdesk.Application.Tickets;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Helpdesk.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.TryAddSingleton(TimeProvider.System);
        services.AddValidatorsFromAssemblyContaining<RegisterRequestValidator>();
        services.AddScoped<AuthService>();
        services.AddScoped<TicketService>();
        services.AddScoped<TicketCommentService>();
        services.AddScoped<TicketHistoryService>();
        services.AddScoped<CategoryService>();
        services.AddScoped<AgentService>();

        return services;
    }

    /// <summary>
    /// Only for the seed-demo command; the API never calls it, so the web app has no service that resets the data.
    /// The seeder gets its own ticket and comment services, built with <see cref="DemoClock"/> as their clock;
    /// everything else, the DbContext included, comes from the same scope, so all of it shares one connection.
    /// </summary>
    public static IServiceCollection AddDemoSeeder(this IServiceCollection services)
    {
        services.TryAddSingleton(DemoTickets.Script);
        services.AddSingleton<DemoClock>();
        services.AddScoped(provider =>
        {
            var clock = provider.GetRequiredService<DemoClock>();
            return ActivatorUtilities.CreateInstance<DemoSeeder>(
                provider,
                ActivatorUtilities.CreateInstance<TicketService>(provider, clock),
                ActivatorUtilities.CreateInstance<TicketCommentService>(provider, clock));
        });

        return services;
    }
}

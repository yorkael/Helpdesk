using Helpdesk.Domain.Enums;

namespace Helpdesk.Application.Demo;

/// <summary>What the demo seeder creates, in order. Registered as a service so a test can give the seeder another one.</summary>
public sealed record DemoScript(IReadOnlyList<DemoTicket> Tickets);

/// <param name="Category">The name of one of the categories the migrations seed.</param>
/// <param name="Age">How long before the seeding the ticket was created.</param>
/// <param name="Steps">What happened to the ticket afterwards, in order.</param>
public sealed record DemoTicket(
    string Title,
    string Description,
    string Category,
    TicketPriority Priority,
    DemoAccount Creator,
    TimeSpan Age,
    IReadOnlyList<DemoStep> Steps);

/// <param name="After">How long after the ticket's creation the step happened.</param>
/// <param name="Actor">Who did it, with the role of their account.</param>
public abstract record DemoStep(TimeSpan After, DemoAccount Actor);

public sealed record DemoAssignment(TimeSpan After, DemoAccount Actor, DemoAccount Assignee) : DemoStep(After, Actor);

public sealed record DemoStatusChange(TimeSpan After, DemoAccount Actor, TicketStatus Status) : DemoStep(After, Actor);

public sealed record DemoComment(TimeSpan After, DemoAccount Actor, string Content, bool IsInternal) : DemoStep(After, Actor);

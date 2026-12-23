using Helpdesk.Api.Authentication;
using Helpdesk.Api.RateLimiting;
using Helpdesk.Application.Tickets;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Helpdesk.Api.Controllers;

[ApiController]
[Route("api/tickets")]
public sealed class TicketsController(TicketService ticketService) : ControllerBase
{
    /// <summary>The creator comes from the access token; assignee and status cannot be sent.</summary>
    [Authorize(Policy = AuthorizationPolicies.ClientOnly)]
    [HttpPost]
    [EnableRateLimiting(WriteRateLimiting.PolicyName)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType<TicketResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Create(CreateTicketRequest request, CancellationToken cancellationToken)
    {
        var ticket = await ticketService.CreateAsync(request, User.GetUserId(), cancellationToken);
        return StatusCode(StatusCodes.Status201Created, ticket);
    }

    /// <summary>
    /// The caller's role, read from the access token, decides which tickets they may see; the filters only
    /// narrow that set. There is no creator parameter, and unknown parameters are ignored.
    /// </summary>
    /// <remarks>
    /// Bound as separate parameters, not as one object, so a value that cannot be converted is reported under
    /// the same name the client sent (page, not Page), like the errors from FluentValidation.
    /// </remarks>
    [Authorize]
    [HttpGet]
    [ProducesResponseType<PagedResponse<TicketListItem>>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> List(
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        [FromQuery] string? status,
        [FromQuery] string? priority,
        [FromQuery] Guid? assignedToId,
        [FromQuery] Guid? categoryId,
        [FromQuery] string? search,
        CancellationToken cancellationToken)
    {
        var request = new ListTicketsRequest(page, pageSize, status, priority, assignedToId, categoryId, search);
        var tickets = await ticketService.ListAsync(request, User.GetUserId(), User.GetUserRole(), cancellationToken);
        return Ok(tickets);
    }

    /// <summary>
    /// One ticket with its description and the category, creator and assignee names. The caller's role, read from
    /// the access token, decides which tickets they may read.
    /// </summary>
    /// <remarks>
    /// A ticket the caller may not see answers 404, like one that does not exist, so its existence is not revealed.
    /// </remarks>
    [Authorize]
    [HttpGet("{id:guid}")]
    [ProducesResponseType<TicketDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Get(Guid id, CancellationToken cancellationToken)
    {
        var ticket = await ticketService.GetAsync(id, User.GetUserId(), User.GetUserRole(), cancellationToken);
        return Ok(ticket);
    }

    /// <summary>
    /// An agent takes an unassigned ticket for themselves; an admin assigns or reassigns any ticket to an active
    /// agent. The user making the change comes from the access token. Sending the current assignee changes nothing.
    /// </summary>
    /// <remarks>
    /// A ticket the caller may not see answers 404, like one that does not exist, so its existence is not revealed.
    /// </remarks>
    [Authorize(Policy = AuthorizationPolicies.StaffOnly)]
    [HttpPut("{id:guid}/assignee")]
    [EnableRateLimiting(WriteRateLimiting.PolicyName)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType<TicketResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Assign(Guid id, AssignTicketRequest request, CancellationToken cancellationToken)
    {
        var ticket = await ticketService.AssignAsync(id, request, User.GetUserId(), User.GetUserRole(), cancellationToken);
        return Ok(ticket);
    }

    /// <summary>
    /// Moves a ticket to another status if the transition table allows it. The user making the change comes from
    /// the access token. Sending the current status changes nothing.
    /// </summary>
    /// <remarks>
    /// A ticket the caller may not see answers 404, like one that does not exist, so its existence is not revealed.
    /// </remarks>
    [Authorize(Policy = AuthorizationPolicies.StaffOnly)]
    [HttpPut("{id:guid}/status")]
    [EnableRateLimiting(WriteRateLimiting.PolicyName)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType<TicketResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> ChangeStatus(
        Guid id,
        ChangeTicketStatusRequest request,
        CancellationToken cancellationToken)
    {
        var ticket = await ticketService.ChangeStatusAsync(id, request, User.GetUserId(), User.GetUserRole(), cancellationToken);
        return Ok(ticket);
    }
}

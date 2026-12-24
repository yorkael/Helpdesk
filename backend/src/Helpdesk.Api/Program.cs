using Helpdesk.Api.Authentication;
using Helpdesk.Api.Demo;
using Helpdesk.Api.Errors;
using Helpdesk.Api.Http;
using Helpdesk.Api.RateLimiting;
using Helpdesk.Application;
using Helpdesk.Infrastructure;

// "seed-demo" resets the demo data and exits before the web server starts (see DemoSeedCommand).
var seedDemo = args is [DemoSeedCommand.Name];

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddJwtAuthentication();
builder.Services.AddPublicRegistrationSwitch();
builder.Services.AddWriteRateLimiting();

if (seedDemo)
{
    builder.Services.AddDemoSeeder();
    builder.Services.AddDemoDataStore();
}

builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ProblemDetailsExceptionHandler>();

// FluentValidation is the single source of input rules, so MVC must not add its own
// implicit [Required] for non-nullable properties.
builder.Services.AddControllers(options => options.SuppressImplicitRequiredAttributeForNonNullableReferenceTypes = true)
    // A body that cannot be deserialized (e.g. a number where text is expected) gets a generic message
    // instead of the JSON exception, which names internal types.
    .AddJsonOptions(options => options.AllowInputFormatterExceptionMessages = false);
builder.Services.AddOpenApi();

var app = builder.Build();

// Build only creates the services: Kestrel starts in app.Run(), which this path never reaches.
if (seedDemo)
{
    var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger(typeof(DemoSeedCommand));
    Environment.ExitCode = await DemoSeedCommand.RunAsync(
        app.Services, app.Configuration, logger, DemoSeedCommand.LockTimeout, CancellationToken.None);
    return;
}

// First, so the header also reaches the responses that the middleware below writes or rewrites.
app.UseNoStoreForApi();
app.UseExceptionHandler();
// Gives a problem+json body to empty error responses, such as the 401 and 403 from authentication.
app.UseStatusCodePages();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi().AllowAnonymous();
}

app.UseHttpsRedirection();

app.UseAuthentication();
app.UseAuthorization();
// After authorization: a 401 or a 403 is answered before the limiter, so it uses no quota.
app.UseRateLimiter();

app.MapControllers();
// Anonymous so container and platform probes can call it without a token. The body is only the overall status.
app.MapHealthChecks("/health").AllowAnonymous();

app.Run();

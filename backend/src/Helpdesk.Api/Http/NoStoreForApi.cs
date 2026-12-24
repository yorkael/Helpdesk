namespace Helpdesk.Api.Http;

public static class NoStoreForApi
{
    private static readonly PathString ApiPath = new("/api");

    /// <summary>
    /// Marks every response under /api as not storable by browsers or by a CDN in front of the API. The header is set
    /// just before the response starts, so it also reaches the error responses that later middleware rewrites, such
    /// as the 500 from the exception handler, which clears the headers set before it ran.
    /// </summary>
    public static IApplicationBuilder UseNoStoreForApi(this IApplicationBuilder app) =>
        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments(ApiPath))
            {
                context.Response.OnStarting(() =>
                {
                    context.Response.Headers.CacheControl = "no-store";
                    return Task.CompletedTask;
                });
            }

            await next(context);
        });
}

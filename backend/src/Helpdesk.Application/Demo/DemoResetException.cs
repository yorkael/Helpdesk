namespace Helpdesk.Application.Demo;

/// <summary>A reason the demo data could not be reset. Its message never contains a password.</summary>
public sealed class DemoResetException(string message, Exception? innerException = null)
    : Exception(message, innerException);

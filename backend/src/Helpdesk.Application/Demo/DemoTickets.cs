using Helpdesk.Domain.Enums;
using static Helpdesk.Application.Demo.DemoAccounts;

namespace Helpdesk.Application.Demo;

/// <summary>
/// The tickets of the public demo: every status, priority and category, with assignments, reassignments, public
/// comments and internal notes. Sam Agent's view shows their tickets and the unassigned ones, but not Kim Agent's.
/// </summary>
public static class DemoTickets
{
    public static readonly DemoScript Script = new(
    [
        new(
            "Update the VAT number on invoices",
            "Our VAT number changed last month. Please update it so that future invoices show the new number.",
            "Billing",
            TicketPriority.Medium,
            SamClient,
            Days(12),
            [
                new DemoAssignment(Minutes(60), AlexAdmin, SamAgent),
                new DemoStatusChange(Minutes(70), SamAgent, TicketStatus.InProgress),
                new DemoComment(
                    Minutes(90),
                    SamAgent,
                    "The new VAT number is saved. It will appear on every invoice issued from today.",
                    false),
                new DemoStatusChange(Hours(24), SamAgent, TicketStatus.Resolved),
                new DemoStatusChange(Hours(72), AlexAdmin, TicketStatus.Closed)
            ]),
        new(
            "Search results are missing recent tickets",
            "Tickets created in the last two hours do not show up when I search for them by title.",
            "Technical issue",
            TicketPriority.Medium,
            RobinClient,
            Days(8),
            [
                new DemoAssignment(Minutes(60), AlexAdmin, KimAgent),
                new DemoStatusChange(Hours(3), KimAgent, TicketStatus.InProgress),
                new DemoComment(
                    Minutes(200),
                    KimAgent,
                    "The search index fell behind after last night's maintenance window. A full reindex is running.",
                    true),
                new DemoComment(
                    Hours(22),
                    KimAgent,
                    "The search index has been rebuilt, and recent tickets now appear in the results.",
                    false),
                new DemoStatusChange(Hours(24), KimAgent, TicketStatus.Resolved)
            ]),
        new(
            "How do I change the language of notifications?",
            "Notification emails arrive in English, but our team would prefer Spanish. Where can I change this?",
            "General",
            TicketPriority.Low,
            SamClient,
            Days(6),
            [
                new DemoAssignment(Hours(2), SamAgent, SamAgent),
                new DemoStatusChange(Minutes(125), SamAgent, TicketStatus.InProgress),
                new DemoComment(
                    Minutes(135),
                    SamAgent,
                    "Open Settings, then Notifications, and choose a language under Email language. "
                    + "The change applies to the next email.",
                    false),
                new DemoComment(Hours(5), SamClient, "That worked. Thank you!", false),
                new DemoStatusChange(Minutes(330), SamAgent, TicketStatus.Resolved)
            ]),
        new(
            "Unable to update the company name on the profile",
            "The company name field on our profile is greyed out, so I cannot save the new name.",
            "Account",
            TicketPriority.Medium,
            SamClient,
            Days(4),
            [
                new DemoAssignment(Hours(2), AlexAdmin, KimAgent),
                new DemoStatusChange(Hours(3), KimAgent, TicketStatus.InProgress),
                new DemoAssignment(Hours(24), AlexAdmin, SamAgent),
                new DemoComment(
                    Hours(25),
                    SamAgent,
                    "I have taken over this ticket. The field stays locked while a billing change is pending; "
                    + "I am checking with the billing team.",
                    false)
            ]),
        new(
            "Refund for a duplicate charge",
            "Our card was charged twice for the same monthly plan. Please refund the second charge.",
            "Billing",
            TicketPriority.High,
            SamClient,
            Days(3),
            [
                new DemoAssignment(Minutes(40), SamAgent, SamAgent),
                new DemoStatusChange(Minutes(45), SamAgent, TicketStatus.InProgress),
                new DemoComment(
                    Minutes(60),
                    SamAgent,
                    "The payment provider shows two captures for the same order. The refund was approved by Alex.",
                    true),
                new DemoComment(
                    Minutes(90),
                    SamAgent,
                    "We found the duplicate charge. Would you like the refund on the original card or as account credit?",
                    false),
                new DemoStatusChange(Minutes(91), SamAgent, TicketStatus.WaitingOnCustomer)
            ]),
        new(
            "Dashboard charts do not load in the mobile app",
            "Since this morning the charts on the dashboard stay blank in the mobile app. The website works fine.",
            "Technical issue",
            TicketPriority.High,
            SamClient,
            Days(2),
            [
                new DemoAssignment(Hours(1), SamAgent, SamAgent),
                new DemoStatusChange(Minutes(65), SamAgent, TicketStatus.InProgress),
                new DemoComment(
                    Minutes(80),
                    SamAgent,
                    "Thanks for the report. Which version of the app are you using?",
                    false),
                new DemoComment(Hours(3), SamClient, "Version 4.2.1 on Android.", false),
                new DemoComment(
                    Hours(4),
                    SamAgent,
                    "Reproduced on Android with version 4.2.1. Escalated to the mobile team.",
                    true)
            ]),
        new(
            "Duplicate: dashboard charts are blank",
            "The charts on the dashboard are empty on my phone.",
            "Technical issue",
            TicketPriority.Medium,
            SamClient,
            Hours(46),
            [
                new DemoComment(
                    Minutes(15),
                    SamAgent,
                    "This is the same problem as \"Dashboard charts do not load in the mobile app\". "
                    + "We will follow up on that ticket, so I am closing this one.",
                    false),
                new DemoStatusChange(Minutes(20), SamAgent, TicketStatus.Closed)
            ]),
        new(
            "Scheduled report was sent twice this morning",
            "The weekly sales report arrived twice at 8:00 today. Only one copy should be sent.",
            "Technical issue",
            TicketPriority.Medium,
            RobinClient,
            Hours(30),
            [
                new DemoAssignment(Minutes(30), AlexAdmin, SamAgent),
                new DemoStatusChange(Hours(2), SamAgent, TicketStatus.InProgress),
                new DemoComment(
                    Minutes(130),
                    SamAgent,
                    "The scheduler retried the job after a timeout. Both runs have different job IDs.",
                    true)
            ]),
        new(
            "Export to CSV times out for large reports",
            "Exporting a report with more than a year of data fails after about a minute with a timeout message.",
            "Technical issue",
            TicketPriority.Low,
            RobinClient,
            Hours(27),
            []),
        new(
            "Two-factor codes are rejected",
            "Every code from my authenticator app is rejected, so I cannot sign in.",
            "Account",
            TicketPriority.Urgent,
            RobinClient,
            Hours(24),
            [
                new DemoAssignment(Minutes(15), SamAgent, SamAgent),
                new DemoStatusChange(Minutes(20), SamAgent, TicketStatus.InProgress),
                new DemoComment(
                    Minutes(40),
                    SamAgent,
                    "Codes are rejected when the phone's clock is off. Please set the time to update automatically "
                    + "and try again.",
                    false),
                new DemoStatusChange(Minutes(41), SamAgent, TicketStatus.WaitingOnCustomer)
            ]),
        new(
            "Password reset email never arrives",
            "I requested a password reset three times, but no email has arrived, not even in the spam folder.",
            "Account",
            TicketPriority.Urgent,
            SamClient,
            Hours(6),
            [
                new DemoAssignment(Minutes(20), AlexAdmin, KimAgent),
                new DemoComment(
                    Minutes(35),
                    KimAgent,
                    "The mail logs show the message was deferred by the receiving server. Checking the bounce details.",
                    true)
            ]),
        new(
            "Invoice shows the wrong billing address",
            "The latest invoice shows our previous office address. Please update it to the current one.",
            "Billing",
            TicketPriority.Medium,
            SamClient,
            Hours(5),
            [
                new DemoComment(Hours(1), SamClient, "Last month's invoice shows the same old address.", false)
            ]),
        new(
            "Request to add a second user to our account",
            "We would like to give a colleague access to our account. Is there an extra cost?",
            "Account",
            TicketPriority.Low,
            RobinClient,
            Hours(3),
            [])
    ]);

    private static TimeSpan Days(int days) => TimeSpan.FromDays(days);

    private static TimeSpan Hours(int hours) => TimeSpan.FromHours(hours);

    private static TimeSpan Minutes(int minutes) => TimeSpan.FromMinutes(minutes);
}

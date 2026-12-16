# Acity incident response — operational draft

Owner / Information Officer: TODO. Deputy and technical incident contact: TODO.
Confirm these roles and register the appropriate Information Officer before treating this plan as approved. This document does not replace legal assessment.

1. Record discovery time, reporter, affected systems, suspected access and immediate risks in a restricted incident record outside the public GitHub repository. Never paste passwords, tokens or member exports into GitHub issues.
2. Contain the issue: revoke affected calendar links and integration grants, disable compromised accounts, restrict deployments and rotate exposed keys using the secrets manager. Preserve evidence before destructive remediation. Do not delete relevant audit history while an incident is investigated.
3. Preserve relevant audit IDs, provider logs and deployment identifiers with access limited to investigators. Record each action and its time. Ask Neon/GitHub or other affected operators to preserve relevant evidence and provide incident details.
4. Establish what information was accessed/acquired, whose records were affected (including religious membership and minors), the likely consequences and whether access continues. Involve the Information Officer and a South African privacy lawyer. Operators should inform Acity immediately where the statutory grounds apply.
5. Assess POPIA section 22. Where there are reasonable grounds to believe personal information was accessed/acquired by an unauthorised person, the responsible party must notify the Regulator and affected people subject to statutory exceptions. Notify as soon as reasonably possible; do not assume the GDPR 72-hour period applies. Preserve the basis for any delay.
6. Use the Information Regulator's current security-compromise eServices process: https://eservices.inforegulator.org.za/compromises/default.aspx . Supply facts known at the time and update as the investigation progresses. Do not wait for a perfect forensic report if reporting is already required.
7. Prepare member communications describing what happened, likely consequences, steps taken, recommended protective actions and a contact. The Information Officer approves delivery. The app does not automatically submit regulatory reports or send breach communications.
8. Restore access only after fixing and validating the cause. Review privileges, keys, vulnerable dependencies and backup integrity. Monitor for recurrence and document follow-up actions, owners and deadlines.

Source: https://inforegulator.org.za/2025/08/19/fact-sheet-handling-of-security-compromises/ . Review this document after incidents and material system changes.

# Audit action catalogue

<!-- Generated from backend/src/audit/registry-actions.ts by `npm run audit:catalogue` (in backend/). Do not edit by hand: a test fails when this is out of date. -->

Every action Hire Adda writes to its audit trail: 1039 in all. Each one's category decides how long its entries are kept (by default; the audit log settings can change it, and a legal hold keeps entries longer), and its severity how the audit page and the alerts treat it. How the trail works: [infra/AUDIT-RUNBOOK.md](../infra/AUDIT-RUNBOOK.md).

| Category     | Kept    | Actions |
| ------------ | ------- | ------: |
| Security     | 8 years |     181 |
| Admin        | 8 years |     640 |
| Finance      | 8 years |      86 |
| User actions | 3 years |     114 |
| Data access  | 1 year  |      18 |

## Security

Kept 8 years (LONG).

| Action                                      | What it records                                      | Severity |
| ------------------------------------------- | ---------------------------------------------------- | -------- |
| `ACCOUNT_DATA_DOWNLOAD`                     | Account data downloaded by its owner                 | NOTICE   |
| `ACCOUNT_DATA_EXPORT`                       | Copy of account data asked for by its owner          | NOTICE   |
| `ACCOUNT_DELETED_ON_REQUEST`                | Account deleted at its owner’s request               | WARNING  |
| `ACTIVATE_USER`                             | Activate User                                        | INFO     |
| `ADMIN_EMAIL_CHANGED`                       | Admin email changed                                  | NOTICE   |
| `ADMIN_EMAIL_CHANGE_INITIATED`              | Admin email change initiated                         | NOTICE   |
| `ADMIN_EMAIL_OTP_RESENT`                    | Admin email otp resent                               | INFO     |
| `ADMIN_LOCK_FORCE_RELEASE`                  | Admin lock force release                             | INFO     |
| `ADMIN_MFA_BACKUP_CODES_REGENERATED`        | Admin mfa backup codes regenerated                   | INFO     |
| `ADMIN_MFA_BACKUP_REGEN`                    | Admin mfa backup regen                               | INFO     |
| `ADMIN_MFA_DISABLE`                         | Admin mfa disable                                    | CRITICAL |
| `ADMIN_MFA_ENABLE`                          | Admin mfa enable                                     | NOTICE   |
| `ADMIN_MFA_SETUP`                           | Admin mfa setup                                      | INFO     |
| `ADMIN_MOBILE_ADD_INITIATED`                | Admin mobile add initiated                           | INFO     |
| `ADMIN_MOBILE_CHANGED`                      | Admin mobile changed                                 | NOTICE   |
| `ADMIN_MOBILE_CHANGE_INITIATED`             | Admin mobile change initiated                        | NOTICE   |
| `ADMIN_MOBILE_OTP_RESENT`                   | Admin mobile otp resent                              | INFO     |
| `ADMIN_MOBILE_REMOVED`                      | Admin mobile removed                                 | WARNING  |
| `ADMIN_PASSWORD_CHANGED`                    | Admin password changed                               | NOTICE   |
| `ADMIN_PASSWORD_CHANGE_INITIATED`           | Admin password change initiated                      | NOTICE   |
| `ADMIN_PASSWORD_OTP_RESENT`                 | Admin password otp resent                            | INFO     |
| `ADMIN_PERMISSIONS_CLONE`                   | Admin permissions clone                              | CRITICAL |
| `ADMIN_PERMISSIONS_REVOKE_ALL`              | Admin permissions revoke all                         | CRITICAL |
| `ADMIN_PERMISSIONS_SET`                     | Admin permissions set                                | CRITICAL |
| `ADMIN_PERMISSION_GRANT`                    | Admin permission grant                               | CRITICAL |
| `ADMIN_PERMISSION_REVOKE`                   | Admin permission revoke                              | WARNING  |
| `ADMIN_RESET_PASSWORD`                      | Admin Reset Password                                 | WARNING  |
| `ADMIN_ROLES_SET`                           | Admin roles set                                      | CRITICAL |
| `ADMIN_ROLE_ASSIGN`                         | Admin role assign                                    | CRITICAL |
| `ADMIN_ROLE_CREATE`                         | Admin Role Created                                   | INFO     |
| `ADMIN_ROLE_DELETE`                         | Admin role delete                                    | WARNING  |
| `ADMIN_ROLE_UNASSIGN`                       | Admin role unassign                                  | INFO     |
| `ADMIN_ROLE_UPDATE`                         | Admin Role Changed                                   | NOTICE   |
| `ADMIN_WHATSAPP_CHANGE_INITIATED`           | Admin whatsapp change initiated                      | NOTICE   |
| `ADMIN_WHATSAPP_REMOVED`                    | Admin whatsapp removed                               | WARNING  |
| `ADMIN_WHATSAPP_VERIFIED`                   | Admin whatsapp verified                              | INFO     |
| `ADMIN_WHATSAPP_VERIFY_INITIATED`           | Admin whatsapp verify initiated                      | INFO     |
| `API_KEY_CREATE`                            | API key made                                         | NOTICE   |
| `API_KEY_REVOKE`                            | API key revoked                                      | NOTICE   |
| `API_KEY_STAFF_REVOKE`                      | API key revoked by staff                             | WARNING  |
| `AUTH_EMAIL_CHANGE`                         | Email address changed                                | WARNING  |
| `AUTH_EMAIL_CHANGE_OTP_RESEND`              | Email change code resent                             | INFO     |
| `AUTH_EMAIL_CHANGE_START`                   | Email change started                                 | NOTICE   |
| `AUTH_EMAIL_VERIFY`                         | Email address verified                               | INFO     |
| `AUTH_EMAIL_VERIFY_RESEND`                  | Email verification resent                            | INFO     |
| `AUTH_MFA_CHALLENGE`                        | Second factor at sign-in                             | INFO     |
| `AUTH_MOBILE_CHANGE`                        | Mobile number changed                                | WARNING  |
| `AUTH_MOBILE_CHANGE_OTP_RESEND`             | Mobile change code resent                            | INFO     |
| `AUTH_MOBILE_CHANGE_START`                  | Mobile change started                                | NOTICE   |
| `AUTH_MOBILE_OTP_RESEND`                    | Mobile code resent                                   | INFO     |
| `AUTH_MOBILE_VERIFY`                        | Mobile number verified                               | INFO     |
| `AUTH_PASSWORD_CHANGE_START`                | Password change started                              | INFO     |
| `AUTH_PASSWORD_RESET`                       | Password reset                                       | WARNING  |
| `AUTH_PASSWORD_RESET_REQUEST`               | Password reset requested                             | NOTICE   |
| `AUTH_REAUTH_CODE_SEND`                     | Re-authentication code sent                          | INFO     |
| `AUTH_REGISTER`                             | Account registered                                   | INFO     |
| `AUTH_SIGN_IN`                              | Signed in (password)                                 | INFO     |
| `AUTH_SIGN_IN_PASSKEY`                      | Signed in (passkey)                                  | INFO     |
| `AUTH_SIGN_IN_SOCIAL`                       | Signed in (Google, LinkedIn or Firebase)             | INFO     |
| `AUTH_SIGN_OUT`                             | Signed out                                           | INFO     |
| `AUTH_SIGN_OUT_EVERYWHERE`                  | Signed out everywhere                                | NOTICE   |
| `AUTH_WHATSAPP_NUMBER_CHANGE`               | WhatsApp number changed                              | NOTICE   |
| `AUTH_WHATSAPP_NUMBER_REMOVE`               | WhatsApp number removed                              | NOTICE   |
| `AUTH_WHATSAPP_VERIFY`                      | WhatsApp number verified                             | INFO     |
| `AUTH_WHATSAPP_VERIFY_START`                | WhatsApp verification started                        | INFO     |
| `BULK_ACTIVATE_USERS`                       | Bulk activate users                                  | INFO     |
| `BULK_DEACTIVATE_USERS`                     | Bulk deactivate users                                | CRITICAL |
| `BULK_DELETE_USERS`                         | Bulk delete users                                    | CRITICAL |
| `BULK_REVOKE_USER_SESSIONS`                 | Bulk revoke user sessions                            | WARNING  |
| `BULK_SEND_PASSWORD_RESET_LINKS`            | Bulk send password reset links                       | WARNING  |
| `BULK_SUSPEND_USERS`                        | Bulk suspend users                                   | CRITICAL |
| `COMPANY_CLAIM_ACCOUNT_TAKEN_OVER`          | Company Claim: Account Taken Over                    | INFO     |
| `COMPANY_CLAIM_ONBOARDING_START`            | Claimed company set-up started                       | NOTICE   |
| `COMPANY_CLAIM_ONBOARDING_VERIFY`           | Claimed company handed over                          | WARNING  |
| `COMPANY_CLAIM_OTP_RESEND`                  | Claimed company set-up code resent                   | INFO     |
| `COMPANY_IDENTITY_HISTORY`                  | Company identity case history                        | INFO     |
| `COMPANY_INTEGRITY_SUSPEND_OWNER`           | Company Owner Suspended                              | WARNING  |
| `COMPANY_JOIN_REQUEST_APPROVED`             | Join Request Approved                                | NOTICE   |
| `COMPANY_JOIN_REQUEST_CANCEL`               | Request to join a company withdrawn                  | INFO     |
| `COMPANY_JOIN_REQUEST_CREATE`               | Request to join a company                            | NOTICE   |
| `COMPANY_JOIN_REQUEST_DECIDE`               | Request to join a company decided                    | NOTICE   |
| `COMPANY_JOIN_REQUEST_DECLINED`             | Join Request Declined                                | INFO     |
| `CONSENT_GIVE`                              | Consent given                                        | NOTICE   |
| `CONSENT_REVOKE`                            | Consent withdrawn                                    | NOTICE   |
| `CREATE_ADMIN`                              | Create admin                                         | CRITICAL |
| `CREATE_USER`                               | Create User                                          | NOTICE   |
| `DATA_EXPORTED`                             | Personal data exported                               | WARNING  |
| `DEACTIVATE_USER`                           | Deactivate User                                      | WARNING  |
| `DELETE_USER`                               | Delete User                                          | CRITICAL |
| `EMAIL_ACCOUNT_CREATE`                      | Email account create                                 | INFO     |
| `EMAIL_ACCOUNT_DELETE`                      | Email account delete                                 | WARNING  |
| `EMAIL_ACCOUNT_UPDATE`                      | Email account update                                 | NOTICE   |
| `EMAIL_UNSUBSCRIBE`                         | Unsubscribed from email (one click)                  | NOTICE   |
| `FRAUD_SIGNAL_HISTORY`                      | Fraud signal                                         | WARNING  |
| `KEEP_ACCOUNT`                              | Account kept: its deletion request taken back        | WARNING  |
| `MFA_BACKUP_CODES_REGENERATED`              | Mfa backup codes regenerated                         | INFO     |
| `MFA_BACKUP_CODE_USED`                      | Mfa backup code used                                 | INFO     |
| `MFA_DISABLED`                              | Mfa disabled                                         | CRITICAL |
| `MFA_ENABLED`                               | Mfa enabled                                          | INFO     |
| `MFA_RECOVERY_COMPLETED`                    | Mfa recovery completed                               | INFO     |
| `MFA_RECOVERY_REQUESTED`                    | Mfa recovery requested                               | INFO     |
| `MFA_SETUP_INITIATED`                       | Mfa setup initiated                                  | INFO     |
| `MFA_VERIFY_FAILED`                         | Mfa verify failed                                    | WARNING  |
| `NOTIFICATION_UNSUBSCRIBE`                  | Unsubscribed from notifications (one click)          | NOTICE   |
| `PASSKEY_REGISTER`                          | Passkey added                                        | NOTICE   |
| `PASSKEY_REMOVE`                            | Passkey removed                                      | WARNING  |
| `PASSWORD_CHANGE`                           | Password Change                                      | NOTICE   |
| `PROFILE_BOOST_ACTIVATE`                    | Profile boost activate                               | INFO     |
| `REMOVE_ADMIN`                              | Remove admin                                         | CRITICAL |
| `REQUEST_ACCOUNT_DELETION`                  | Account deletion requested                           | WARNING  |
| `REVOKE_USER_SESSION`                       | Revoke user session                                  | WARNING  |
| `REVOKE_USER_SESSIONS`                      | Revoke Sessions                                      | WARNING  |
| `SEND_PASSWORD_RESET_LINK`                  | Password Reset Link Sent                             | WARNING  |
| `SEND_PASSWORD_RESET_OTP`                   | Send password reset otp                              | WARNING  |
| `SESSIONS_REVOKE_ALL`                       | All other sessions signed out                        | WARNING  |
| `SESSION_REVOKE`                            | Session signed out                                   | NOTICE   |
| `SESSION_TOKEN_REUSED`                      | Session token reused                                 | WARNING  |
| `SUPER_ADMIN_COMPANY_JOIN_REQUEST_APPROVED` | Join request approved (by Hire Adda)                 | NOTICE   |
| `SUPER_ADMIN_COMPANY_JOIN_REQUEST_DECLINED` | Join request declined (by Hire Adda)                 | INFO     |
| `SUPER_ADMIN_TEAM_FORCE_REVOKE`             | Support: Member Removed                              | CRITICAL |
| `SUPER_ADMIN_TEAM_INVITE_ACCEPTED`          | Team invitation accepted (by Hire Adda)              | NOTICE   |
| `SUPER_ADMIN_TEAM_INVITE_DECLINED`          | Team invitation declined (by Hire Adda)              | INFO     |
| `SUPER_ADMIN_TEAM_INVITE_RESENT`            | Team invitation resent (by Hire Adda)                | INFO     |
| `SUPER_ADMIN_TEAM_INVITE_REVOKED`           | Support: Invitation Withdrawn                        | WARNING  |
| `SUPER_ADMIN_TEAM_INVITE_SENT`              | Team member invited (by Hire Adda)                   | NOTICE   |
| `SUPER_ADMIN_TEAM_INVITE_UPDATED`           | Support: Invitation Changed                          | NOTICE   |
| `SUPER_ADMIN_TEAM_MEMBER_LEFT`              | Team member left (by Hire Adda)                      | NOTICE   |
| `SUPER_ADMIN_TEAM_MEMBER_REACTIVATED`       | Support: Member Reactivated                          | NOTICE   |
| `SUPER_ADMIN_TEAM_MEMBER_REMOVED`           | Team member removed (by Hire Adda)                   | WARNING  |
| `SUPER_ADMIN_TEAM_MEMBER_SUSPENDED`         | Support: Member Suspended                            | WARNING  |
| `SUPER_ADMIN_TEAM_OWNERSHIP_TRANSFERRED`    | Support: Company Owner Changed                       | CRITICAL |
| `SUPER_ADMIN_TEAM_PLATFORM_BLOCK_LIFTED`    | Support: Team Block Lifted                           | WARNING  |
| `SUPER_ADMIN_TEAM_REQUESTER_BLOCKED`        | Blocked from asking to join (by Hire Adda)           | WARNING  |
| `SUPER_ADMIN_TEAM_REQUESTER_UNBLOCKED`      | Support: Join Requester Unblocked                    | NOTICE   |
| `SUPER_ADMIN_TEAM_ROLE_CHANGED`             | Support: Member Access Changed                       | WARNING  |
| `SUSPEND_USER`                              | Suspend User                                         | WARNING  |
| `TEAM_HISTORY`                              | Team history                                         | INFO     |
| `TEAM_INVITE_ACCEPTED`                      | Team Invitation Accepted                             | NOTICE   |
| `TEAM_INVITE_DECLINED`                      | Team Invitation Declined                             | INFO     |
| `TEAM_INVITE_RESENT`                        | Team Invitation Resent                               | INFO     |
| `TEAM_INVITE_REVOKED`                       | Team Invitation Withdrawn                            | NOTICE   |
| `TEAM_INVITE_SENT`                          | Team Invitation Sent                                 | NOTICE   |
| `TEAM_INVITE_UPDATED`                       | Team Invitation Changed                              | NOTICE   |
| `TEAM_MEMBER_FORCE_REVOKE`                  | Team Member Force-Removed (older entries)            | WARNING  |
| `TEAM_MEMBER_LEFT`                          | Team Member Left                                     | NOTICE   |
| `TEAM_MEMBER_REACTIVATED`                   | Team Member Reactivated                              | NOTICE   |
| `TEAM_MEMBER_REMOVED`                       | Team Member Removed                                  | WARNING  |
| `TEAM_MEMBER_SUSPENDED`                     | Team Member Suspended                                | WARNING  |
| `TEAM_OWNERSHIP_TRANSFERRED`                | Company Handed Over                                  | CRITICAL |
| `TEAM_PLATFORM_BLOCK_LIFTED`                | Platform block lifted                                | WARNING  |
| `TEAM_REQUESTER_BLOCKED`                    | Join Requester Blocked                               | WARNING  |
| `TEAM_REQUESTER_UNBLOCKED`                  | Join Requester Unblocked                             | NOTICE   |
| `TEAM_ROLE_CHANGED`                         | Team Member Access Changed                           | WARNING  |
| `UNLOCK_CV_CONTACT`                         | Unlock cv contact                                    | INFO     |
| `UPDATE_USER_ROLE`                          | Update User Role                                     | NOTICE   |
| `WA_CHANNEL_CREATE`                         | WhatsApp number connected                            | NOTICE   |
| `WA_CHANNEL_SET_DEFAULT`                    | WhatsApp default sending number changed              | NOTICE   |
| `WA_CHANNEL_UPDATE`                         | WhatsApp number or its access token changed          | NOTICE   |
| `WA_CONTACT_OPTED_OUT`                      | WhatsApp contact opted out (STOP)                    | NOTICE   |
| `WA_CONVERSION_KEY_CREATE`                  | WhatsApp conversion key made                         | NOTICE   |
| `WA_CONVERSION_KEY_REVOKE`                  | WhatsApp conversion key revoked                      | NOTICE   |
| `WA_CONVERSION_KEY_UPDATE`                  | WhatsApp conversion key changed                      | INFO     |
| `WA_FLOW_KEY_RETIRE`                        | WhatsApp Flows encryption key retired                | NOTICE   |
| `WA_FLOW_KEY_ROTATE`                        | WhatsApp Flows encryption key rotated                | NOTICE   |
| `WA_FLOW_KEY_UPLOAD`                        | WhatsApp Flows encryption key uploaded to Meta again | NOTICE   |
| `WA_IDENTITY_ACK`                           | WhatsApp contact's identity change acknowledged      | NOTICE   |
| `WA_NUMBER_DEREGISTER`                      | WhatsApp number deregistered from the Cloud API      | WARNING  |
| `WA_NUMBER_PIN`                             | WhatsApp number's two-step PIN changed               | NOTICE   |
| `WA_NUMBER_REGISTER`                        | WhatsApp number registered with the Cloud API        | NOTICE   |
| `WA_WEBHOOK_CREATE`                         | WhatsApp webhook added                               | NOTICE   |
| `WA_WEBHOOK_DELETE`                         | WhatsApp webhook removed                             | WARNING  |
| `WA_WEBHOOK_SECRET_ROTATE`                  | WhatsApp webhook signing secret rotated              | NOTICE   |
| `WA_WEBHOOK_UPDATE`                         | WhatsApp webhook changed                             | NOTICE   |
| `WEBHOOK_AUTO_DISABLE`                      | Webhook switched off after failing repeatedly        | WARNING  |
| `WEBHOOK_CREATE`                            | Webhook added                                        | NOTICE   |
| `WEBHOOK_DELETE`                            | Webhook removed                                      | WARNING  |
| `WEBHOOK_SECRET_ROTATE`                     | Webhook signing secret rotated                       | NOTICE   |
| `WEBHOOK_STAFF_DISABLE`                     | Webhook switched off by staff                        | WARNING  |
| `WEBHOOK_STAFF_ENABLE`                      | Webhook switched back on by staff                    | NOTICE   |
| `WEBHOOK_UPDATE`                            | Webhook changed                                      | NOTICE   |
| `WHATSAPP_OPT_IN_SET`                       | WhatsApp messages opt-in changed                     | NOTICE   |

## Admin

Kept 8 years (LONG).

| Action                                   | What it records                                                                                                                                                    | Severity |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| `ADD_MODERATION_KEYWORD`                 | Add moderation keyword                                                                                                                                             | INFO     |
| `ADD_OFF_PLATFORM_RESUMES`               | Add off platform resumes                                                                                                                                           | INFO     |
| `ADMIN_CANDIDATE_ANONYMOUS_SET`          | Staff turned a candidate’s anonymous profile on or off                                                                                                             | NOTICE   |
| `ADMIN_CANDIDATE_RESUME_DELETE`          | Staff deleted a candidate’s resume                                                                                                                                 | WARNING  |
| `ADMIN_CANDIDATE_RESUME_UPLOAD`          | Staff uploaded a candidate’s resume                                                                                                                                | NOTICE   |
| `ADMIN_COMPANY_COVER_REMOVE`             | Staff removed a company’s cover image                                                                                                                              | INFO     |
| `ADMIN_COMPANY_COVER_UPLOAD`             | Staff uploaded a company’s cover image                                                                                                                             | INFO     |
| `ADMIN_COMPANY_LOGO_REMOVE`              | Staff removed a company’s logo                                                                                                                                     | INFO     |
| `ADMIN_COMPANY_LOGO_UPLOAD`              | Staff uploaded a company’s logo                                                                                                                                    | INFO     |
| `ADMIN_COMPANY_OFFICE_PHOTO_ADD`         | Staff added a company’s office photo                                                                                                                               | INFO     |
| `ADMIN_COMPANY_OFFICE_PHOTO_EDIT`        | Staff edited a company’s office photo caption                                                                                                                      | INFO     |
| `ADMIN_COMPANY_OFFICE_PHOTO_REMOVE`      | Staff removed a company’s office photo                                                                                                                             | INFO     |
| `ADMIN_COMPANY_OFFICE_PHOTO_REORDER`     | Staff reordered a company’s office photos                                                                                                                          | INFO     |
| `ADMIN_REPORT_GENERATED`                 | Admin report generated                                                                                                                                             | INFO     |
| `ADMIN_REPORT_REQUESTED`                 | Admin report requested                                                                                                                                             | INFO     |
| `ANALYTICS_ALERT_UPDATED`                | Analytics alert acknowledged, snoozed, resolved or reopened                                                                                                        | INFO     |
| `ANALYTICS_CHECK_RUN`                    | Analytics alerts checked on request                                                                                                                                | INFO     |
| `ANALYTICS_EXPORTED`                     | Platform analytics exported                                                                                                                                        | INFO     |
| `ASSISTED_HIRING_ASSIGNED`               | Assisted Hiring: Assigned                                                                                                                                          | INFO     |
| `ASSISTED_HIRING_BRIEF_UPDATED`          | Assisted Hiring: Brief Edited                                                                                                                                      | NOTICE   |
| `ASSISTED_HIRING_CALL_HELD`              | Assisted Hiring: Call Held                                                                                                                                         | INFO     |
| `ASSISTED_HIRING_CALL_NO_SHOW`           | Assisted Hiring: Call Missed                                                                                                                                       | INFO     |
| `ASSISTED_HIRING_CALL_RESCHEDULED`       | Assisted Hiring: Call Moved                                                                                                                                        | INFO     |
| `ASSISTED_HIRING_CALL_SCHEDULED`         | Assisted Hiring: Call Booked                                                                                                                                       | INFO     |
| `ASSISTED_HIRING_CANCELLED`              | Assisted Hiring: Cancelled                                                                                                                                         | WARNING  |
| `ASSISTED_HIRING_CLAIMED`                | Assisted Hiring: Taken                                                                                                                                             | INFO     |
| `ASSISTED_HIRING_COMPLETED`              | Assisted Hiring: Completed                                                                                                                                         | INFO     |
| `ASSISTED_HIRING_CREATED`                | Assisted Hiring: Opened by Hand                                                                                                                                    | INFO     |
| `ASSISTED_HIRING_CV_UPLOADED`            | Assisted Hiring: CV Uploaded                                                                                                                                       | INFO     |
| `ASSISTED_HIRING_DELIVERED`              | Assisted Hiring: Profiles Delivered                                                                                                                                | INFO     |
| `ASSISTED_HIRING_EXTENDED`               | Assisted Hiring: Validity Extended                                                                                                                                 | INFO     |
| `ASSISTED_HIRING_HISTORY`                | Assisted hiring history                                                                                                                                            | INFO     |
| `ASSISTED_HIRING_JOB_LINKED`             | Assisted Hiring: Job Linked                                                                                                                                        | INFO     |
| `ASSISTED_HIRING_JOB_UNLINKED`           | Assisted Hiring: Job Unlinked                                                                                                                                      | INFO     |
| `ASSISTED_HIRING_MESSAGE`                | Assisted Hiring: Message to Company                                                                                                                                | INFO     |
| `ASSISTED_HIRING_NOTE`                   | Assisted Hiring: Internal Note                                                                                                                                     | INFO     |
| `ASSISTED_HIRING_PROFILE_ADDED`          | Assisted Hiring: Profile Shortlisted                                                                                                                               | INFO     |
| `ASSISTED_HIRING_PROFILE_REMOVED`        | Assisted Hiring: Profile Removed                                                                                                                                   | WARNING  |
| `ASSISTED_HIRING_PROFILE_UPDATED`        | Assisted Hiring: Profile Edited                                                                                                                                    | NOTICE   |
| `ASSISTED_HIRING_ROLE_ADDED`             | Assisted Hiring: Role Added                                                                                                                                        | INFO     |
| `ASSISTED_HIRING_ROLE_REMOVED`           | Assisted Hiring: Role Removed                                                                                                                                      | WARNING  |
| `ASSISTED_HIRING_ROLE_UPDATED`           | Assisted Hiring: Role Edited                                                                                                                                       | NOTICE   |
| `ASSISTED_HIRING_SETTINGS_UPDATED`       | Assisted Hiring: Settings Changed                                                                                                                                  | NOTICE   |
| `ASSISTED_HIRING_SOURCING_STARTED`       | Assisted Hiring: Sourcing Started                                                                                                                                  | INFO     |
| `ASSISTED_HIRING_UNASSIGNED`             | Assisted Hiring: Unassigned                                                                                                                                        | INFO     |
| `ATS_CONNECTION_DISCONNECT`              | ATS Connection: Disconnected by Hire Adda                                                                                                                          | INFO     |
| `ATS_CONNECT_REQUEST_APPROVE`            | ATS Connection: Request Approved                                                                                                                                   | NOTICE   |
| `ATS_CONNECT_REQUEST_DECLINE`            | ATS Connection: Request Declined                                                                                                                                   | INFO     |
| `AUDIT_ALERT_RAISED`                     | Audit alert raised                                                                                                                                                 | NOTICE   |
| `AUDIT_ARCHIVE_CREATED`                  | Audit month archived                                                                                                                                               | NOTICE   |
| `AUDIT_ARCHIVE_EXPIRED`                  | Audit archive deleted at retention                                                                                                                                 | WARNING  |
| `AUDIT_ARCHIVE_RESTORED`                 | Audit archive restored                                                                                                                                             | WARNING  |
| `AUDIT_CHAIN_ANCHORED`                   | Audit chain anchored off-site                                                                                                                                      | INFO     |
| `AUDIT_ENTRIES_PSEUDONYMISED`            | Deleted account's audit data pseudonymised                                                                                                                         | WARNING  |
| `AUDIT_INTEGRITY_CHECKED`                | Audit integrity checked                                                                                                                                            | INFO     |
| `AUDIT_INTEGRITY_CHECK_STARTED`          | Audit integrity check started                                                                                                                                      | NOTICE   |
| `AUDIT_LEGAL_HOLD_CREATE`                | Audit legal hold placed                                                                                                                                            | CRITICAL |
| `AUDIT_LEGAL_HOLD_RELEASE`               | Audit legal hold released                                                                                                                                          | CRITICAL |
| `AUDIT_LOG_EXPORTED`                     | Audit log exported                                                                                                                                                 | CRITICAL |
| `AUDIT_LOG_EXPORT_DOWNLOADED`            | Audit export downloaded                                                                                                                                            | WARNING  |
| `AUDIT_LOG_VERIFIED`                     | Audit entries verified                                                                                                                                             | NOTICE   |
| `AUDIT_RETENTION_UPDATE`                 | Audit retention changed                                                                                                                                            | CRITICAL |
| `AUDIT_SAVED_VIEW_CREATE`                | Audit saved view create                                                                                                                                            | INFO     |
| `AUDIT_SAVED_VIEW_DELETE`                | Audit saved view delete                                                                                                                                            | INFO     |
| `AUDIT_SAVED_VIEW_UPDATE`                | Audit saved view update                                                                                                                                            | INFO     |
| `AUDIT_SETTINGS_UPDATE`                  | Audit alerts or streaming changed                                                                                                                                  | CRITICAL |
| `AUDIT_STREAM_TEST`                      | Audit streaming tested                                                                                                                                             | INFO     |
| `AUDIT_WEEKLY_SUMMARY_SENT`              | Weekly audit summary sent                                                                                                                                          | INFO     |
| `BULK_DELETE_OFF_PLATFORM`               | Bulk delete off platform                                                                                                                                           | CRITICAL |
| `BULK_EXPORT_CANDIDATES`                 | Bulk export candidates                                                                                                                                             | CRITICAL |
| `BULK_EXPORT_RESUMES`                    | Bulk export resumes                                                                                                                                                | CRITICAL |
| `BULK_EXPORT_USERS`                      | Bulk export users                                                                                                                                                  | CRITICAL |
| `BULK_NOTIFY_USERS`                      | Bulk notify users                                                                                                                                                  | INFO     |
| `CAMPAIGN_LINK_CREATED`                  | Campaign link made                                                                                                                                                 | INFO     |
| `CAMPAIGN_LINK_DELETED`                  | Campaign link deleted                                                                                                                                              | NOTICE   |
| `CAMPAIGN_LINK_UPDATED`                  | Campaign link changed or archived                                                                                                                                  | INFO     |
| `CANCEL_EXPORT_JOB`                      | Cancel export job                                                                                                                                                  | WARNING  |
| `CANCEL_MANDATE`                         | Cancel mandate                                                                                                                                                     | WARNING  |
| `CANDIDATE_DATA_CVS_EXPORTED`            | Candidate CVs downloaded in a bundle                                                                                                                               | WARNING  |
| `CANDIDATE_DATA_EXPORTED`                | Candidate data exported                                                                                                                                            | WARNING  |
| `CAREER_CONTENT_CREATE`                  | Career content written                                                                                                                                             | INFO     |
| `CAREER_CONTENT_DELETE`                  | Career content deleted                                                                                                                                             | NOTICE   |
| `CAREER_CONTENT_LOAD_DRAFTS`             | Hire Adda’s career content drafts loaded                                                                                                                           | INFO     |
| `CAREER_CONTENT_STATUS`                  | Career content approved, archived or taken back                                                                                                                    | NOTICE   |
| `CAREER_CONTENT_UPDATE`                  | Career content edited                                                                                                                                              | INFO     |
| `COMMUNITY_BATCH_CANCELLED`              | Bulk Post batch cancelled: Any posts it had already made stay.                                                                                                     | NOTICE   |
| `COMMUNITY_BATCH_FAILED_ROWS_DOWNLOADED` | Bulk Post’s failed rows downloaded: They can have contact details in them.                                                                                         | NOTICE   |
| `COMMUNITY_BATCH_FINISHED`               | Bulk Post batch finished                                                                                                                                           | INFO     |
| `COMMUNITY_BATCH_STARTED`                | Bulk Post batch started: Each post it makes has its own entry.                                                                                                     | NOTICE   |
| `COMMUNITY_BATCH_UNDONE`                 | Bulk Post batch undone: Its posts were moved to Trash. Each one has its own entry.                                                                                 | WARNING  |
| `COMMUNITY_CONTACT_UNBLOCKED`            | Blocked number or email allowed on community posts again                                                                                                           | NOTICE   |
| `COMMUNITY_DETAILS_REMOVED`              | Someone’s details removed from a community post: From the post, its unsaved edits, its earlier versions and its Bulk Post batch. The details aren’t in this entry. | WARNING  |
| `COMMUNITY_INSIGHTS_EXPORTED`            | Community Insights exported: Counts only, with posts’ headlines. Never who anyone was.                                                                             | NOTICE   |
| `COMMUNITY_LINK_PREVIEWED`               | Link looked up for a community post: Our server opened the page and its picture once, for the link’s card.                                                         | INFO     |
| `COMMUNITY_MEDIA_UPLOADED`               | Upload added for a community post                                                                                                                                  | INFO     |
| `COMMUNITY_POLL_ENDED`                   | Community poll ended early                                                                                                                                         | INFO     |
| `COMMUNITY_POLL_REOPENED`                | Community poll opened again                                                                                                                                        | INFO     |
| `COMMUNITY_POSTS_BULK`                   | Bulk action on community posts refused: Each post a bulk action changes has its own entry.                                                                         | NOTICE   |
| `COMMUNITY_POSTS_EXPORTED`               | Community posts exported                                                                                                                                           | NOTICE   |
| `COMMUNITY_POST_ARCHIVED`                | Community post archived                                                                                                                                            | NOTICE   |
| `COMMUNITY_POST_ARCHIVED_AUTOMATICALLY`  | Closed community post archived after its time                                                                                                                      | INFO     |
| `COMMUNITY_POST_CHECK_OVERRIDDEN`        | Community post published past the money or ID check                                                                                                                | WARNING  |
| `COMMUNITY_POST_CLOSED`                  | Community post closed                                                                                                                                              | NOTICE   |
| `COMMUNITY_POST_CLOSED_AUTOMATICALLY`    | Community post closed on its end date                                                                                                                              | INFO     |
| `COMMUNITY_POST_COPIED`                  | Community post copied as a new draft                                                                                                                               | INFO     |
| `COMMUNITY_POST_CREATED`                 | Community post started                                                                                                                                             | INFO     |
| `COMMUNITY_POST_DELETED`                 | Community post deleted for good                                                                                                                                    | WARNING  |
| `COMMUNITY_POST_DELETED_AUTOMATICALLY`   | Community post deleted after its time in Trash                                                                                                                     | NOTICE   |
| `COMMUNITY_POST_EDITS_DISCARDED`         | Unsaved edits to a community post discarded                                                                                                                        | INFO     |
| `COMMUNITY_POST_LABELS_CHANGED`          | Community post’s labels changed                                                                                                                                    | INFO     |
| `COMMUNITY_POST_MOVED_TO_TOP`            | Community post moved to the top                                                                                                                                    | INFO     |
| `COMMUNITY_POST_PINNED`                  | Community post pinned                                                                                                                                              | INFO     |
| `COMMUNITY_POST_PUBLISHED`               | Community post published                                                                                                                                           | NOTICE   |
| `COMMUNITY_POST_PUBLISHED_ON_SCHEDULE`   | Community post published on schedule                                                                                                                               | NOTICE   |
| `COMMUNITY_POST_PUBLISHER_CHANGED`       | Community post’s publisher changed                                                                                                                                 | NOTICE   |
| `COMMUNITY_POST_REOPENED`                | Community post reopened                                                                                                                                            | NOTICE   |
| `COMMUNITY_POST_RESCHEDULED`             | Scheduled community post’s time changed                                                                                                                            | INFO     |
| `COMMUNITY_POST_RESTORED`                | Community post restored from Trash                                                                                                                                 | NOTICE   |
| `COMMUNITY_POST_SAVED`                   | Community draft saved                                                                                                                                              | INFO     |
| `COMMUNITY_POST_SCHEDULED`               | Community post scheduled                                                                                                                                           | INFO     |
| `COMMUNITY_POST_SCHEDULE_HELD`           | Scheduled community post held                                                                                                                                      | WARNING  |
| `COMMUNITY_POST_TRASHED`                 | Community post moved to Trash                                                                                                                                      | NOTICE   |
| `COMMUNITY_POST_UNARCHIVED`              | Community post unarchived                                                                                                                                          | NOTICE   |
| `COMMUNITY_POST_UNPINNED`                | Community post unpinned                                                                                                                                            | INFO     |
| `COMMUNITY_POST_UNSCHEDULED`             | Community post taken off the schedule                                                                                                                              | INFO     |
| `COMMUNITY_POST_UPDATED`                 | Community post updated                                                                                                                                             | INFO     |
| `COMMUNITY_POST_VERSION_RESTORED`        | Earlier version of a community post restored                                                                                                                       | NOTICE   |
| `COMMUNITY_PUBLISHER_DELETED`            | Saved community publisher removed                                                                                                                                  | INFO     |
| `COMMUNITY_PUBLISHER_SAVED`              | Community publisher saved                                                                                                                                          | INFO     |
| `COMMUNITY_REPORT_HANDLED`               | Report of a community post handled                                                                                                                                 | NOTICE   |
| `COMMUNITY_SETTINGS_UPDATED`             | Community feed settings changed                                                                                                                                    | WARNING  |
| `COMPANY_ALIAS_ADD`                      | Company alias add                                                                                                                                                  | INFO     |
| `COMPANY_ALIAS_REMOVE`                   | Company alias remove                                                                                                                                               | WARNING  |
| `COMPANY_BRANDING_REFETCH`               | Company branding refetch                                                                                                                                           | INFO     |
| `COMPANY_BRANDING_REMOVE`                | Company branding remove                                                                                                                                            | WARNING  |
| `COMPANY_BRANDING_REPLACE`               | Company branding replace                                                                                                                                           | INFO     |
| `COMPANY_CLAIM_COMPLETED`                | Company Claim Completed                                                                                                                                            | INFO     |
| `COMPANY_CLAIM_DECISION`                 | Company Claim Decision                                                                                                                                             | INFO     |
| `COMPANY_CLAIM_HISTORY`                  | Company claim history                                                                                                                                              | INFO     |
| `COMPANY_CLAIM_INFO_SUBMIT`              | Company claim information sent                                                                                                                                     | INFO     |
| `COMPANY_CLAIM_LINK_RESENT`              | Company Claim Link Resent                                                                                                                                          | INFO     |
| `COMPANY_CLAIM_NOTE`                     | Company Claim Note                                                                                                                                                 | INFO     |
| `COMPANY_CLAIM_REGISTRY_LOOKUP`          | GST registry looked up (claim)                                                                                                                                     | INFO     |
| `COMPANY_CLAIM_SUBMIT`                   | Company claim submitted                                                                                                                                            | NOTICE   |
| `COMPANY_HIDDEN_BY_HOLD`                 | Company page hidden while the company is held                                                                                                                      | WARNING  |
| `COMPANY_IDENTITY_ALERT_RESPONSE`        | Verified Owner Answered an Alert                                                                                                                                   | INFO     |
| `COMPANY_IDENTITY_BLOCK_ADD`             | Identity Blocklist Add                                                                                                                                             | WARNING  |
| `COMPANY_IDENTITY_BLOCK_REMOVE`          | Identity Blocklist Remove                                                                                                                                          | WARNING  |
| `COMPANY_INTEGRITY_CASE_CREATE`          | Integrity Case Opened                                                                                                                                              | INFO     |
| `COMPANY_INTEGRITY_CASE_DECISION`        | Integrity Case Decision                                                                                                                                            | INFO     |
| `COMPANY_INTEGRITY_HOLD`                 | Company Held For Review                                                                                                                                            | INFO     |
| `COMPANY_INTEGRITY_HOLD_CLEARED`         | Company Review Hold Cleared                                                                                                                                        | INFO     |
| `COMPANY_INTEGRITY_LIFT`                 | Company Restriction Lifted                                                                                                                                         | INFO     |
| `COMPANY_INTEGRITY_MERGE`                | Integrity Merge                                                                                                                                                    | INFO     |
| `COMPANY_INTEGRITY_NOTE`                 | Integrity Case Note                                                                                                                                                | INFO     |
| `COMPANY_INTEGRITY_RESTRICT`             | Company Restricted                                                                                                                                                 | INFO     |
| `COMPANY_INTEGRITY_SETTINGS_UPDATE`      | Integrity Settings Update                                                                                                                                          | NOTICE   |
| `COMPANY_INTEGRITY_SEVERITY`             | Integrity Case Severity                                                                                                                                            | INFO     |
| `COMPANY_INTEGRITY_SWEEP_RUN`            | Integrity Sweep Run                                                                                                                                                | INFO     |
| `COMPANY_MERGE`                          | Company merge                                                                                                                                                      | INFO     |
| `COMPANY_REGISTRATION_MATCH_DECISION`    | Unclaimed Page Merge / Dismiss                                                                                                                                     | INFO     |
| `COMPANY_REPORT_SUBMITTED`               | Company Reported                                                                                                                                                   | INFO     |
| `COMPANY_REVIEW_MODERATE`                | Company review moderated                                                                                                                                           | NOTICE   |
| `COMPANY_UNCLAIMED_MATCH_CONFIRM`        | Unclaimed company match confirmed                                                                                                                                  | NOTICE   |
| `COMPANY_VISIBILITY`                     | Company visibility                                                                                                                                                 | INFO     |
| `CONSUMERS_SUMMARY`                      | Event consumers, hourly summary                                                                                                                                    | INFO     |
| `CONTACT_MESSAGE_DELETE`                 | Contact Message Delete                                                                                                                                             | WARNING  |
| `CREATE_CURATED_LISTING`                 | Create curated listing                                                                                                                                             | INFO     |
| `CREATE_OFF_PLATFORM_CANDIDATE`          | Create off platform candidate                                                                                                                                      | INFO     |
| `DELETE_CURATED_LISTING`                 | Delete curated listing                                                                                                                                             | WARNING  |
| `DELETE_JOB`                             | Delete Job                                                                                                                                                         | WARNING  |
| `DELETE_OFF_PLATFORM_CANDIDATE`          | Delete off platform candidate                                                                                                                                      | WARNING  |
| `DELETE_OFF_PLATFORM_RESUME`             | Delete off platform resume                                                                                                                                         | WARNING  |
| `DISCOVERY_SEED_RESET`                   | Discovery seed reset                                                                                                                                               | NOTICE   |
| `EMAIL_ASSET_UPLOAD`                     | Email asset upload                                                                                                                                                 | INFO     |
| `EMAIL_ATTACHMENT_UPLOAD`                | Email attachment upload                                                                                                                                            | INFO     |
| `EMAIL_BULK_UNDO`                        | Email bulk undo                                                                                                                                                    | INFO     |
| `EMAIL_CAMPAIGN_ARCHIVE`                 | Email campaign archive                                                                                                                                             | INFO     |
| `EMAIL_CAMPAIGN_BULK`                    | Email campaign bulk                                                                                                                                                | INFO     |
| `EMAIL_CAMPAIGN_CANCEL`                  | Email campaign cancel                                                                                                                                              | WARNING  |
| `EMAIL_CAMPAIGN_CREATE`                  | Email campaign create                                                                                                                                              | INFO     |
| `EMAIL_CAMPAIGN_DELETE`                  | Email campaign delete                                                                                                                                              | WARNING  |
| `EMAIL_CAMPAIGN_DUPLICATE`               | Email campaign duplicate                                                                                                                                           | INFO     |
| `EMAIL_CAMPAIGN_LAUNCH`                  | Email campaign launch                                                                                                                                              | INFO     |
| `EMAIL_CAMPAIGN_LAUNCHED_ON_SCHEDULE`    | Email campaign launched at its scheduled time                                                                                                                      | INFO     |
| `EMAIL_CAMPAIGN_MATERIALIZE`             | Email campaign materialize                                                                                                                                         | INFO     |
| `EMAIL_CAMPAIGN_PAUSE`                   | Email campaign pause                                                                                                                                               | NOTICE   |
| `EMAIL_CAMPAIGN_RECONCILE`               | Email campaign reconcile                                                                                                                                           | INFO     |
| `EMAIL_CAMPAIGN_RECURRING_RUN`           | Email campaign's recurring run launched                                                                                                                            | INFO     |
| `EMAIL_CAMPAIGN_RESUME`                  | Email campaign resume                                                                                                                                              | NOTICE   |
| `EMAIL_CAMPAIGN_RETRY`                   | Email campaign retry                                                                                                                                               | INFO     |
| `EMAIL_CAMPAIGN_SAVE_AS_TEMPLATE`        | Email campaign save as template                                                                                                                                    | INFO     |
| `EMAIL_CAMPAIGN_STEPS_UPDATE`            | Email campaign steps update                                                                                                                                        | NOTICE   |
| `EMAIL_CAMPAIGN_STOP_RECURRENCE`         | Email campaign stop recurrence                                                                                                                                     | INFO     |
| `EMAIL_CAMPAIGN_TEMPLATE_DELETE`         | Email campaign template delete                                                                                                                                     | WARNING  |
| `EMAIL_CAMPAIGN_TEMPLATE_USE`            | Email campaign template use                                                                                                                                        | INFO     |
| `EMAIL_CAMPAIGN_TEST`                    | Email campaign test                                                                                                                                                | INFO     |
| `EMAIL_CAMPAIGN_UPDATE`                  | Email campaign update                                                                                                                                              | NOTICE   |
| `EMAIL_CAMPAIGN_VARIANTS_UPDATE`         | Email campaign variants update                                                                                                                                     | NOTICE   |
| `EMAIL_CANNED_REPLY_CREATE`              | Email canned reply create                                                                                                                                          | INFO     |
| `EMAIL_CANNED_REPLY_DELETE`              | Email canned reply delete                                                                                                                                          | WARNING  |
| `EMAIL_CANNED_REPLY_UPDATE`              | Email canned reply update                                                                                                                                          | NOTICE   |
| `EMAIL_CONTACT_BLOCK`                    | Email contact block                                                                                                                                                | WARNING  |
| `EMAIL_CONTACT_BULK_DELETE`              | Email contact bulk delete                                                                                                                                          | CRITICAL |
| `EMAIL_CONTACT_BULK_TAG`                 | Email contact bulk tag                                                                                                                                             | INFO     |
| `EMAIL_CONTACT_BULK_UPDATE`              | Email contact bulk update                                                                                                                                          | NOTICE   |
| `EMAIL_CONTACT_CREATE`                   | Email contact create                                                                                                                                               | INFO     |
| `EMAIL_CONTACT_DATA_EXPORT`              | Email contact data export                                                                                                                                          | WARNING  |
| `EMAIL_CONTACT_DELETE`                   | Email contact delete                                                                                                                                               | WARNING  |
| `EMAIL_CONTACT_ERASE`                    | Email contact erase                                                                                                                                                | INFO     |
| `EMAIL_CONTACT_IMPORT`                   | Email contact import                                                                                                                                               | INFO     |
| `EMAIL_CONTACT_UPDATE`                   | Email contact update                                                                                                                                               | NOTICE   |
| `EMAIL_FOLDER_CREATE`                    | Email folder create                                                                                                                                                | INFO     |
| `EMAIL_FOLDER_DELETE`                    | Email folder delete                                                                                                                                                | WARNING  |
| `EMAIL_FOLDER_RENAME`                    | Email folder rename                                                                                                                                                | INFO     |
| `EMAIL_MAILBOX_ATTACHMENT_UPLOAD`        | Email mailbox attachment upload                                                                                                                                    | INFO     |
| `EMAIL_MAILBOX_COPY`                     | Mailbox messages copied                                                                                                                                            | INFO     |
| `EMAIL_MAILBOX_DELETE`                   | Mailbox messages deleted                                                                                                                                           | WARNING  |
| `EMAIL_MAILBOX_FORWARD`                  | Mailbox message forwarded                                                                                                                                          | NOTICE   |
| `EMAIL_MAILBOX_MOVE`                     | Mailbox messages moved                                                                                                                                             | NOTICE   |
| `EMAIL_MAILBOX_SEND`                     | Email mailbox send                                                                                                                                                 | INFO     |
| `EMAIL_PLATFORM_SYNC`                    | Email platform sync                                                                                                                                                | INFO     |
| `EMAIL_RULE_CREATE`                      | Email rule create                                                                                                                                                  | NOTICE   |
| `EMAIL_RULE_DELETE`                      | Email rule delete                                                                                                                                                  | WARNING  |
| `EMAIL_RULE_UPDATE`                      | Email rule update                                                                                                                                                  | NOTICE   |
| `EMAIL_SCHEDULED_SEND_CANCEL`            | Email scheduled send cancel                                                                                                                                        | NOTICE   |
| `EMAIL_SEGMENT_CREATE`                   | Email segment create                                                                                                                                               | INFO     |
| `EMAIL_SEGMENT_DELETE`                   | Email segment delete                                                                                                                                               | WARNING  |
| `EMAIL_SEGMENT_UPDATE`                   | Email segment update                                                                                                                                               | NOTICE   |
| `EMAIL_SENDER_CREATE`                    | Email sender create                                                                                                                                                | INFO     |
| `EMAIL_SENDER_DELETE`                    | Email sender delete                                                                                                                                                | WARNING  |
| `EMAIL_SENDER_UPDATE`                    | Email sender update                                                                                                                                                | NOTICE   |
| `EMAIL_SENDER_VERIFY`                    | Email sender verify                                                                                                                                                | INFO     |
| `EMAIL_SETTINGS_UPDATE`                  | Email settings update                                                                                                                                              | NOTICE   |
| `EMAIL_SET_BULK_DELETE`                  | Email set bulk delete                                                                                                                                              | CRITICAL |
| `EMAIL_SET_CREATE`                       | Email set create                                                                                                                                                   | NOTICE   |
| `EMAIL_SET_DELETE`                       | Email set delete                                                                                                                                                   | WARNING  |
| `EMAIL_SET_MEMBERS_ADD`                  | Email set members add                                                                                                                                              | NOTICE   |
| `EMAIL_SET_MEMBERS_REMOVE`               | Email set members remove                                                                                                                                           | WARNING  |
| `EMAIL_SET_UPDATE`                       | Email set update                                                                                                                                                   | NOTICE   |
| `EMAIL_SNIPPET_CREATE`                   | Email snippet create                                                                                                                                               | INFO     |
| `EMAIL_SNIPPET_DELETE`                   | Email snippet delete                                                                                                                                               | WARNING  |
| `EMAIL_SNIPPET_UPDATE`                   | Email snippet update                                                                                                                                               | NOTICE   |
| `EMAIL_SUPPRESSION_ADD`                  | Email suppression add                                                                                                                                              | INFO     |
| `EMAIL_SUPPRESSION_BULK_REMOVE`          | Email suppression bulk remove                                                                                                                                      | WARNING  |
| `EMAIL_SUPPRESSION_IMPORT`               | Email suppression import                                                                                                                                           | INFO     |
| `EMAIL_SUPPRESSION_REMOVE`               | Email suppression remove                                                                                                                                           | WARNING  |
| `EMAIL_TEMPLATE_BULK_DELETE`             | Email template bulk delete                                                                                                                                         | CRITICAL |
| `EMAIL_TEMPLATE_BULK_DUPLICATE`          | Email template bulk duplicate                                                                                                                                      | INFO     |
| `EMAIL_TEMPLATE_BULK_STATUS`             | Email template bulk status                                                                                                                                         | INFO     |
| `EMAIL_TEMPLATE_CREATE`                  | Email template create                                                                                                                                              | INFO     |
| `EMAIL_TEMPLATE_DELETE`                  | Email template delete                                                                                                                                              | WARNING  |
| `EMAIL_TEMPLATE_DUPLICATE`               | Email template duplicate                                                                                                                                           | INFO     |
| `EMAIL_TEMPLATE_HISTORY`                 | Email template history                                                                                                                                             | INFO     |
| `EMAIL_TEMPLATE_RESTORE`                 | Email template restore                                                                                                                                             | NOTICE   |
| `EMAIL_TEMPLATE_TEST`                    | Email template test                                                                                                                                                | INFO     |
| `EMAIL_TEMPLATE_TEST_SEND`               | Test email sent                                                                                                                                                    | INFO     |
| `EMAIL_TEMPLATE_UPDATE`                  | Email template update                                                                                                                                              | NOTICE   |
| `EMAIL_THREAD_ARCHIVE`                   | Email thread archive                                                                                                                                               | INFO     |
| `EMAIL_THREAD_ASSIGN`                    | Email thread assign                                                                                                                                                | NOTICE   |
| `EMAIL_THREAD_BULK`                      | Email thread bulk                                                                                                                                                  | INFO     |
| `EMAIL_THREAD_LABELS`                    | Email thread labels                                                                                                                                                | INFO     |
| `EMAIL_THREAD_NOTE_ADD`                  | Email thread note add                                                                                                                                              | INFO     |
| `EMAIL_THREAD_REPLY`                     | Email thread reply                                                                                                                                                 | INFO     |
| `EMAIL_THREAD_SEND_SCHEDULE`             | Email thread send schedule                                                                                                                                         | NOTICE   |
| `EMAIL_THREAD_STATUS`                    | Email thread status                                                                                                                                                | INFO     |
| `EMAIL_UNSUBSCRIBE_BULK_DELETE`          | Email unsubscribe bulk delete                                                                                                                                      | CRITICAL |
| `EMAIL_UNSUBSCRIBE_RESUBSCRIBE`          | Email unsubscribe resubscribe                                                                                                                                      | INFO     |
| `EMPLOYER_ATS_CONNECT`                   | Employer ats connect                                                                                                                                               | INFO     |
| `EMPLOYER_ATS_DISCONNECT`                | Employer ats disconnect                                                                                                                                            | INFO     |
| `EMPLOYER_NOTICE_BULK_RESEND`            | Employer notice bulk resend                                                                                                                                        | INFO     |
| `EMPLOYER_NOTICE_EXPORT`                 | Employer notice export                                                                                                                                             | WARNING  |
| `EMPLOYER_NOTICE_HISTORY`                | Employer notice history                                                                                                                                            | INFO     |
| `EMPLOYER_NOTICE_MANUAL_DECISION`        | Employer notice manual decision                                                                                                                                    | INFO     |
| `EMPLOYER_NOTICE_PERIOD`                 | Employer notice period                                                                                                                                             | INFO     |
| `EMPLOYER_NOTICE_RESEND`                 | Employer notice resend                                                                                                                                             | INFO     |
| `EMPLOYER_NOTICE_RESPONSE`               | Employer answered a notice                                                                                                                                         | NOTICE   |
| `EMPLOYER_NOTICE_TEMPLATE_APPROVE`       | Employer notice template approve                                                                                                                                   | NOTICE   |
| `EMPLOYER_OPT_OUT_CONFIRM`               | Employer opt-out confirmed                                                                                                                                         | WARNING  |
| `EMPLOYER_OPT_OUT_REQUEST`               | Employer opt-out requested                                                                                                                                         | WARNING  |
| `EMPLOYER_OPT_OUT_REQUEST_DECISION`      | Employer opt out request decision                                                                                                                                  | INFO     |
| `EMPLOYMENT_VERIFICATION_CONTACT`        | Employment verification contact                                                                                                                                    | INFO     |
| `EXTERNAL_JOBS_ANALYTICS_EXPORT`         | External jobs analytics export                                                                                                                                     | WARNING  |
| `EXTERNAL_JOBS_APPLICANTS_EXPORT`        | External job applicants exported                                                                                                                                   | WARNING  |
| `EXTERNAL_JOBS_COUNSEL_GATE`             | External jobs counsel gate                                                                                                                                         | CRITICAL |
| `EXTERNAL_JOBS_ENGINE_STATE`             | External jobs engine state                                                                                                                                         | CRITICAL |
| `EXTERNAL_JOBS_HIDE_ALL`                 | External jobs hide all                                                                                                                                             | INFO     |
| `EXTERNAL_JOBS_NOTIFY_PREFS_UPDATE`      | External jobs notify prefs update                                                                                                                                  | NOTICE   |
| `EXTERNAL_JOBS_RUN`                      | External jobs run                                                                                                                                                  | INFO     |
| `EXTERNAL_JOBS_SETTINGS`                 | External jobs settings                                                                                                                                             | NOTICE   |
| `EXTERNAL_JOB_ACTION`                    | External job action                                                                                                                                                | INFO     |
| `EXTERNAL_JOB_BLOCKLIST`                 | External job blocklist                                                                                                                                             | INFO     |
| `EXTERNAL_JOB_BULK`                      | External jobs bulk action                                                                                                                                          | NOTICE   |
| `EXTERNAL_JOB_BULK_CANCEL`               | External job bulk cancel                                                                                                                                           | WARNING  |
| `EXTERNAL_JOB_COMPANY_DECISION`          | External job company decision                                                                                                                                      | INFO     |
| `EXTERNAL_JOB_EDIT`                      | External job edit                                                                                                                                                  | NOTICE   |
| `EXTERNAL_JOB_EDIT_HISTORY`              | External job edited by staff                                                                                                                                       | INFO     |
| `EXTERNAL_JOB_EXPORT`                    | External job export                                                                                                                                                | WARNING  |
| `EXTERNAL_JOB_QUARANTINE_DECISION`       | External job quarantine decision                                                                                                                                   | INFO     |
| `EXTERNAL_JOB_SOURCE_TEST`               | External job source test                                                                                                                                           | INFO     |
| `FLAG_FRAUD`                             | Flag fraud                                                                                                                                                         | WARNING  |
| `FLAG_JOB`                               | Flag Job                                                                                                                                                           | WARNING  |
| `GOV_NOTICE_ENTER`                       | Gov notice enter                                                                                                                                                   | INFO     |
| `GOV_NOTICE_FLAG_DISMISS`                | Gov notice flag dismiss                                                                                                                                            | WARNING  |
| `GOV_NOTICE_WATCH_CREATE`                | Gov notice watch create                                                                                                                                            | INFO     |
| `GOV_NOTICE_WATCH_DELETE`                | Gov notice watch delete                                                                                                                                            | WARNING  |
| `GOV_NOTICE_WATCH_UPDATE`                | Gov notice watch update                                                                                                                                            | NOTICE   |
| `GOV_WATCH_CHECK`                        | Gov watch check                                                                                                                                                    | INFO     |
| `GST_RECHECK_MANUAL`                     | Verified company's GSTIN re-checked by hand                                                                                                                        | NOTICE   |
| `GST_RECHECK_REGISTRY`                   | Verified company's GSTIN re-checked with the registry (paid)                                                                                                       | NOTICE   |
| `GST_REGISTRY_LOOKUP`                    | GST registry looked up                                                                                                                                             | INFO     |
| `HIRING_ENQUIRY_ASSIGN`                  | Hiring Enquiry Assign                                                                                                                                              | NOTICE   |
| `HIRING_ENQUIRY_EMAIL`                   | Hiring Enquiry Email Sent                                                                                                                                          | INFO     |
| `HIRING_ENQUIRY_FOLLOW_UP`               | Hiring Enquiry Follow-up Set                                                                                                                                       | INFO     |
| `HIRING_ENQUIRY_HISTORY`                 | Hiring enquiry history                                                                                                                                             | INFO     |
| `HIRING_ENQUIRY_LINK`                    | Hiring Enquiry Linked To Account                                                                                                                                   | INFO     |
| `HIRING_ENQUIRY_NOTE`                    | Hiring Enquiry Note / Call Logged                                                                                                                                  | INFO     |
| `HIRING_ENQUIRY_STATUS`                  | Hiring Enquiry Status Change                                                                                                                                       | INFO     |
| `HIRING_ENQUIRY_UPDATE`                  | Hiring Enquiry Details Update                                                                                                                                      | NOTICE   |
| `INGEST_BLOCKLIST_ADD`                   | Ingest blocklist add                                                                                                                                               | INFO     |
| `INGEST_BLOCKLIST_REMOVE`                | Ingest blocklist remove                                                                                                                                            | WARNING  |
| `INGEST_CHANGE_ACTION`                   | Ingest change action                                                                                                                                               | NOTICE   |
| `INGEST_SEED_ADD`                        | Ingest seed add                                                                                                                                                    | INFO     |
| `INGEST_SEED_DELETE`                     | Ingest seed delete                                                                                                                                                 | WARNING  |
| `JOB_BOARD_ACTION`                       | Job board action                                                                                                                                                   | INFO     |
| `JOB_BOARD_BULK`                         | External job boards bulk action                                                                                                                                    | NOTICE   |
| `JOB_BOARD_CREATE`                       | Job board create                                                                                                                                                   | INFO     |
| `JOB_BOARD_UPDATE`                       | Job board update                                                                                                                                                   | NOTICE   |
| `JOB_DUPLICATE_CONFIRM`                  | Job duplicate confirm                                                                                                                                              | INFO     |
| `JOB_DUPLICATE_MERGE`                    | Job duplicate merge                                                                                                                                                | INFO     |
| `JOB_DUPLICATE_NOT_DUPLICATE`            | Job duplicate not duplicate                                                                                                                                        | INFO     |
| `JOB_DUPLICATE_SPLIT`                    | Job duplicate split                                                                                                                                                | INFO     |
| `JOB_DUPLICATE_SWAP`                     | Job duplicate swap                                                                                                                                                 | INFO     |
| `JOB_INGEST_CANCEL`                      | Job ingest cancel                                                                                                                                                  | WARNING  |
| `JOB_INGEST_RERUN`                       | Job ingest rerun                                                                                                                                                   | INFO     |
| `JOB_INGEST_SUSPECT_BULK_DECISION`       | Job ingest suspect bulk decision                                                                                                                                   | INFO     |
| `JOB_INGEST_SUSPECT_DECISION`            | Job ingest suspect decision                                                                                                                                        | INFO     |
| `JOB_MAPPING_REPROCESS`                  | Job mapping reprocess                                                                                                                                              | INFO     |
| `JOB_MAPPING_RULE_CREATE`                | Job mapping rule create                                                                                                                                            | INFO     |
| `JOB_MAPPING_RULE_DELETE`                | Job mapping rule delete                                                                                                                                            | WARNING  |
| `JOB_MAPPING_RULE_UPDATE`                | Job mapping rule update                                                                                                                                            | NOTICE   |
| `JOB_PAUSED_BY_HOLD`                     | Job paused while its company is held                                                                                                                               | WARNING  |
| `JOB_REPORT_RESOLVE`                     | Job report resolve                                                                                                                                                 | INFO     |
| `JOB_REVIEW_APPROVE`                     | Job approved after review: it went live                                                                                                                            | NOTICE   |
| `JOB_REVIEW_REJECT`                      | Job not approved after review: sent back to the employer                                                                                                           | WARNING  |
| `JOB_ROUTE_CREATE`                       | Job route create                                                                                                                                                   | INFO     |
| `JOB_ROUTE_DELETE`                       | Job route delete                                                                                                                                                   | WARNING  |
| `JOB_ROUTE_FIELD_POLICY`                 | Job route field policy                                                                                                                                             | INFO     |
| `JOB_ROUTE_PAUSE`                        | Job route pause                                                                                                                                                    | NOTICE   |
| `JOB_ROUTE_UPDATE`                       | Job route update                                                                                                                                                   | NOTICE   |
| `JOB_SCHEDULED_RUN_CANCEL`               | Job scheduled run cancel                                                                                                                                           | WARNING  |
| `JOB_SCHEDULED_RUN_CREATE`               | Job scheduled run create                                                                                                                                           | INFO     |
| `JOB_SOURCE_ACTIVATE`                    | External job source activated                                                                                                                                      | NOTICE   |
| `JOB_SOURCE_ACTIVATE_READY`              | Ready external job sources activated                                                                                                                               | NOTICE   |
| `JOB_SOURCE_CREATE`                      | Job source create                                                                                                                                                  | INFO     |
| `JOB_SOURCE_CREDENTIALS`                 | Job source credentials                                                                                                                                             | INFO     |
| `JOB_SOURCE_FIELD_POLICY`                | Job source field policy                                                                                                                                            | INFO     |
| `JOB_SOURCE_HIDE`                        | Job source hide                                                                                                                                                    | INFO     |
| `JOB_SOURCE_IMPORT`                      | Job source import                                                                                                                                                  | INFO     |
| `JOB_SOURCE_LICENCE`                     | Job source licence                                                                                                                                                 | INFO     |
| `JOB_SOURCE_MANUAL_JOBS`                 | Job source manual jobs                                                                                                                                             | INFO     |
| `JOB_SOURCE_OPERATION_UPDATE`            | Job source operation update                                                                                                                                        | NOTICE   |
| `JOB_SOURCE_PAUSE`                       | Job source pause                                                                                                                                                   | NOTICE   |
| `JOB_SOURCE_PURGE`                       | Job source purge                                                                                                                                                   | CRITICAL |
| `JOB_SOURCE_PUSH_KEY`                    | Job source push key                                                                                                                                                | INFO     |
| `JOB_SOURCE_REMOVE`                      | Job source remove                                                                                                                                                  | WARNING  |
| `JOB_SOURCE_RESUME`                      | Job source resume                                                                                                                                                  | NOTICE   |
| `JOB_SOURCE_RUN`                         | Job source run                                                                                                                                                     | INFO     |
| `JOB_SOURCE_UPDATE`                      | Job source update                                                                                                                                                  | NOTICE   |
| `KAFKA_DLQ_DISMISS`                      | Failed event dismissed                                                                                                                                             | WARNING  |
| `KAFKA_DLQ_REPLAY`                       | Failed event replayed                                                                                                                                              | CRITICAL |
| `KAFKA_REPLAY`                           | Events replayed                                                                                                                                                    | CRITICAL |
| `MODERATE_COMPANY_REVIEW_APPROVE`        | Moderate company review approve                                                                                                                                    | NOTICE   |
| `MODERATE_COMPANY_REVIEW_DELETE`         | Moderate company review delete                                                                                                                                     | WARNING  |
| `MODERATE_COMPANY_REVIEW_FLAG`           | Moderate company review flag                                                                                                                                       | WARNING  |
| `MODERATE_COMPANY_REVIEW_REJECT`         | Moderate company review reject                                                                                                                                     | WARNING  |
| `MODERATE_JOB`                           | Moderate Job                                                                                                                                                       | INFO     |
| `PARTNER_JOBS_PUSH`                      | Partner pushed jobs                                                                                                                                                | INFO     |
| `QUEUE_JOB_RETRY`                        | Failed job run again                                                                                                                                               | WARNING  |
| `REMOVE_MODERATION_KEYWORD`              | Remove moderation keyword                                                                                                                                          | WARNING  |
| `REMOVE_USER_AVATAR`                     | Remove Avatar                                                                                                                                                      | WARNING  |
| `REPLAY_WEBHOOK_EVENT`                   | Replay webhook event                                                                                                                                               | INFO     |
| `RESUME_INSIGHTS_EXPORTED`               | Resume builder or parsing activity exported                                                                                                                        | NOTICE   |
| `RESUME_WATERMARK_BULK_DOWNLOAD`         | Resumes downloaded in bulk                                                                                                                                         | WARNING  |
| `STAGE_SETTINGS_UPDATE`                  | Career-stage settings changed                                                                                                                                      | NOTICE   |
| `SUGGESTION_APPROVE`                     | Suggestion approved                                                                                                                                                | INFO     |
| `SUGGESTION_BULK`                        | Suggestions changed in bulk                                                                                                                                        | NOTICE   |
| `SUGGESTION_CREATE`                      | Suggestion added                                                                                                                                                   | INFO     |
| `SUGGESTION_DELETE`                      | Suggestion deleted                                                                                                                                                 | WARNING  |
| `SUGGESTION_GROUP_UPDATE`                | Contextual suggestion list edited                                                                                                                                  | INFO     |
| `SUGGESTION_IMPORT`                      | Suggestions added in bulk                                                                                                                                          | NOTICE   |
| `SUGGESTION_MERGE`                       | Suggestion merged                                                                                                                                                  | NOTICE   |
| `SUGGESTION_PIN`                         | Suggestion pinned                                                                                                                                                  | INFO     |
| `SUGGESTION_REBUILD`                     | Suggestion lists rebuild asked for                                                                                                                                 | INFO     |
| `SUGGESTION_REBUILD_DONE`                | Suggestion lists rebuilt                                                                                                                                           | INFO     |
| `SUGGESTION_RECORDS_UPDATED`             | A suggestion spelling changed in records                                                                                                                           | WARNING  |
| `SUGGESTION_REJECT`                      | Suggestion rejected                                                                                                                                                | INFO     |
| `SUGGESTION_SEND_TO_REVIEW`              | Suggestion sent back to review                                                                                                                                     | INFO     |
| `SUGGESTION_UNMERGE`                     | Suggestion merge undone                                                                                                                                            | NOTICE   |
| `SUGGESTION_UNPIN`                       | Suggestion unpinned                                                                                                                                                | INFO     |
| `SUGGESTION_UPDATE`                      | Suggestion edited                                                                                                                                                  | INFO     |
| `SUPER_ADMIN_JOB_CREATE`                 | Super admin job create                                                                                                                                             | INFO     |
| `SUPER_ADMIN_JOB_UPDATE`                 | Super admin job update                                                                                                                                             | NOTICE   |
| `SUPER_ADMIN_VENDOR_FORCE_HIDE`          | Vendor hidden                                                                                                                                                      | WARNING  |
| `SUPER_ADMIN_VENDOR_HIRE_REMOVED`        | Vendor hire removed                                                                                                                                                | WARNING  |
| `SUPER_ADMIN_VENDOR_HIRE_RESTORED`       | Vendor hire restored                                                                                                                                               | NOTICE   |
| `SUPER_ADMIN_VENDOR_REVIEW_DELETED`      | Vendor review deleted                                                                                                                                              | WARNING  |
| `SUPER_ADMIN_VENDOR_UNHIDE`              | Vendor shown again                                                                                                                                                 | NOTICE   |
| `SUPER_ADMIN_VENDOR_UNVERIFIED`          | Vendor verification removed                                                                                                                                        | WARNING  |
| `SUPER_ADMIN_VENDOR_VERIFIED`            | Vendor verified                                                                                                                                                    | NOTICE   |
| `SUPPORT_MACRO_CREATE`                   | Canned Reply Create                                                                                                                                                | INFO     |
| `SUPPORT_MACRO_DELETE`                   | Canned Reply Delete                                                                                                                                                | WARNING  |
| `SUPPORT_MACRO_UPDATE`                   | Canned Reply Update                                                                                                                                                | NOTICE   |
| `SUPPORT_RULE_CREATE`                    | Auto-reply Rule Create                                                                                                                                             | INFO     |
| `SUPPORT_RULE_DELETE`                    | Auto-reply Rule Delete                                                                                                                                             | WARNING  |
| `SUPPORT_RULE_UPDATE`                    | Auto-reply Rule Update                                                                                                                                             | NOTICE   |
| `SUPPORT_SETTINGS_UPDATE`                | Help Desk Settings Update                                                                                                                                          | NOTICE   |
| `SYSTEM_JOBS_SUMMARY`                    | Background jobs, hourly summary                                                                                                                                    | INFO     |
| `SYSTEM_JOB_FAILED`                      | Background job failed                                                                                                                                              | WARNING  |
| `TICKET_ASSIGN`                          | Ticket Assign                                                                                                                                                      | NOTICE   |
| `TICKET_BULK_UPDATE`                     | Ticket Bulk Update                                                                                                                                                 | NOTICE   |
| `TICKET_CONVERT_ENQUIRY`                 | Ticket Turned Into Hiring Enquiry                                                                                                                                  | INFO     |
| `TICKET_CREATE_FOR_REQUESTER`            | Ticket Opened For Someone                                                                                                                                          | INFO     |
| `TICKET_MERGE`                           | Ticket Merge                                                                                                                                                       | INFO     |
| `TICKET_SPAM`                            | Ticket Marked Spam / Restored                                                                                                                                      | INFO     |
| `TICKET_STATUS_CHANGE`                   | Ticket Status Change                                                                                                                                               | NOTICE   |
| `TICKET_TRIAGE`                          | Ticket Triage (priority, topic, tags, subject)                                                                                                                     | INFO     |
| `TRACKING_SETTINGS_UPDATED`              | Tag and conversion settings changed                                                                                                                                | WARNING  |
| `UPDATE_CANDIDATE_PROFILE`               | Update candidate profile                                                                                                                                           | NOTICE   |
| `UPDATE_COMPANY_PROFILE`                 | Update Company Profile                                                                                                                                             | NOTICE   |
| `UPDATE_CURATED_LISTING`                 | Update curated listing                                                                                                                                             | NOTICE   |
| `UPDATE_FRAUD_RULE`                      | Update fraud rule                                                                                                                                                  | NOTICE   |
| `UPDATE_OFF_PLATFORM_CANDIDATE`          | Update off platform candidate                                                                                                                                      | NOTICE   |
| `UPDATE_SYSTEM_CONFIG`                   | Update system config                                                                                                                                               | CRITICAL |
| `UPDATE_USER_PROFILE`                    | Update User Profile                                                                                                                                                | NOTICE   |
| `UPDATE_VERIFICATION`                    | Update verification                                                                                                                                                | NOTICE   |
| `UPDATE_WATERMARK_CONFIG`                | Update watermark config                                                                                                                                            | NOTICE   |
| `UPLOAD_USER_AVATAR`                     | Upload Avatar                                                                                                                                                      | INFO     |
| `VERIFICATION_APPROVE`                   | Verification Approve                                                                                                                                               | NOTICE   |
| `VERIFICATION_CHAIN_CLEAR`               | Verification Approval Chain Removed                                                                                                                                | NOTICE   |
| `VERIFICATION_CHAIN_SET`                 | Verification Approval Chain Set                                                                                                                                    | NOTICE   |
| `VERIFICATION_EMPLOYMENT_RESPONSE`       | Employer answered an employment check                                                                                                                              | NOTICE   |
| `VERIFICATION_ESCALATE`                  | Verification Escalate                                                                                                                                              | INFO     |
| `VERIFICATION_HISTORY`                   | Verification history                                                                                                                                               | INFO     |
| `VERIFICATION_LEVEL_APPROVE`             | Verification Level Approve                                                                                                                                         | NOTICE   |
| `VERIFICATION_REGISTRY_LOOKUP`           | GST registry looked up (verification)                                                                                                                              | INFO     |
| `VERIFICATION_REJECT`                    | Verification Reject                                                                                                                                                | WARNING  |
| `VERIFICATION_REQUEST_CHANGES`           | Verification Request Changes                                                                                                                                       | NOTICE   |
| `VERIFICATION_REVIEW`                    | Verification reviewed                                                                                                                                              | NOTICE   |
| `VERIFICATION_REVOKE`                    | Verification Revoke                                                                                                                                                | WARNING  |
| `VERIFICATION_SLA_SET`                   | Verification Deadline Set                                                                                                                                          | NOTICE   |
| `WA_ACCOUNT_ALERT`                       | WhatsApp account restricted by Meta (sending paused)                                                                                                               | WARNING  |
| `WA_AGENT_UPDATE`                        | WhatsApp agent changed (cap, languages, labels, manager, status)                                                                                                   | INFO     |
| `WA_ANALYTICS_EXPORT`                    | WhatsApp analytics exported                                                                                                                                        | WARNING  |
| `WA_API_SEND`                            | WhatsApp message sent through the send API (by its key)                                                                                                            | INFO     |
| `WA_ARCHIVE_CONVERSATION`                | Wa archive conversation                                                                                                                                            | INFO     |
| `WA_ASSIGNMENT_RULE_CREATE`              | WhatsApp routing rule made                                                                                                                                         | INFO     |
| `WA_ASSIGNMENT_RULE_DELETE`              | WhatsApp routing rule deleted                                                                                                                                      | NOTICE   |
| `WA_ASSIGNMENT_RULE_UPDATE`              | WhatsApp routing rule changed                                                                                                                                      | INFO     |
| `WA_ASSIGN_CONVERSATION`                 | Wa assign conversation                                                                                                                                             | NOTICE   |
| `WA_AUTOMATION_CREATE`                   | WhatsApp automation made                                                                                                                                           | INFO     |
| `WA_AUTOMATION_DELETE`                   | WhatsApp automation deleted                                                                                                                                        | NOTICE   |
| `WA_AUTOMATION_RUN_CANCEL`               | WhatsApp automation run stopped                                                                                                                                    | INFO     |
| `WA_AUTOMATION_UPDATE`                   | WhatsApp automation changed (or switched on or off)                                                                                                                | INFO     |
| `WA_AUTO_MEDIA_UPLOAD`                   | File uploaded for a WhatsApp automatic reply                                                                                                                       | INFO     |
| `WA_BOT_FLOW_CREATE`                     | Wa bot flow create                                                                                                                                                 | INFO     |
| `WA_BOT_FLOW_DELETE`                     | Wa bot flow delete                                                                                                                                                 | WARNING  |
| `WA_BOT_FLOW_PUBLISH`                    | WhatsApp bot flow published (its draft is now live)                                                                                                                | NOTICE   |
| `WA_BOT_FLOW_START`                      | WhatsApp bot flow started on a conversation                                                                                                                        | INFO     |
| `WA_BOT_FLOW_STOP`                       | WhatsApp bot flow stopped on a conversation                                                                                                                        | INFO     |
| `WA_BOT_FLOW_UPDATE`                     | Wa bot flow update                                                                                                                                                 | INFO     |
| `WA_BOT_FLOW_VERSION_LIVE`               | WhatsApp bot flow version made live (a rollback)                                                                                                                   | NOTICE   |
| `WA_BOT_FLOW_VERSION_RESTORE`            | WhatsApp bot flow version copied back into the draft                                                                                                               | INFO     |
| `WA_BOT_PAUSE`                           | WhatsApp bot paused or resumed for a conversation                                                                                                                  | INFO     |
| `WA_BOT_STEP_CREATE`                     | Wa bot step create                                                                                                                                                 | INFO     |
| `WA_BOT_STEP_DELETE`                     | Wa bot step delete                                                                                                                                                 | WARNING  |
| `WA_BOT_STEP_UPDATE`                     | Wa bot step update                                                                                                                                                 | INFO     |
| `WA_BULK_CONTACTS`                       | Wa bulk contacts                                                                                                                                                   | INFO     |
| `WA_BULK_CONVERSATIONS`                  | Wa bulk conversations                                                                                                                                              | INFO     |
| `WA_CAMPAIGN_AB_REMAINDER`               | WhatsApp A/B test remainder sent to the winner                                                                                                                     | INFO     |
| `WA_CAMPAIGN_AB_WINNER`                  | WhatsApp A/B test winner chosen                                                                                                                                    | INFO     |
| `WA_CAMPAIGN_APPROVAL_DECIDE`            | WhatsApp campaign approved or turned down                                                                                                                          | NOTICE   |
| `WA_CAMPAIGN_APPROVAL_REQUEST`           | WhatsApp campaign sent for approval                                                                                                                                | NOTICE   |
| `WA_CAMPAIGN_CANCEL`                     | Wa campaign cancel                                                                                                                                                 | WARNING  |
| `WA_CAMPAIGN_CREATE`                     | Wa campaign create                                                                                                                                                 | INFO     |
| `WA_CAMPAIGN_DELETE`                     | Wa campaign delete                                                                                                                                                 | WARNING  |
| `WA_CAMPAIGN_DUPLICATE`                  | Wa campaign duplicate                                                                                                                                              | INFO     |
| `WA_CAMPAIGN_FOLLOW_UP_FAILED`           | WhatsApp campaign's undelivered chats flagged to follow up                                                                                                         | INFO     |
| `WA_CAMPAIGN_LAUNCH`                     | Wa campaign launch                                                                                                                                                 | INFO     |
| `WA_CAMPAIGN_LAUNCHED_ON_SCHEDULE`       | WhatsApp campaign launched at its scheduled time                                                                                                                   | INFO     |
| `WA_CAMPAIGN_LINK`                       | Wa campaign link                                                                                                                                                   | INFO     |
| `WA_CAMPAIGN_PAUSE`                      | Wa campaign pause                                                                                                                                                  | NOTICE   |
| `WA_CAMPAIGN_RECURRING_RUN`              | WhatsApp campaign's recurring run launched                                                                                                                         | INFO     |
| `WA_CAMPAIGN_RESUME`                     | Wa campaign resume                                                                                                                                                 | NOTICE   |
| `WA_CAMPAIGN_RETRY`                      | Wa campaign retry                                                                                                                                                  | INFO     |
| `WA_CAMPAIGN_SAVE_TEMPLATE`              | Wa campaign save template                                                                                                                                          | INFO     |
| `WA_CAMPAIGN_STEPS`                      | Wa campaign steps                                                                                                                                                  | INFO     |
| `WA_CAMPAIGN_TEMPLATE_DELETE`            | Wa campaign template delete                                                                                                                                        | WARNING  |
| `WA_CAMPAIGN_TEMPLATE_USE`               | Wa campaign template use                                                                                                                                           | INFO     |
| `WA_CAMPAIGN_TEST_SEND`                  | Wa campaign test send                                                                                                                                              | INFO     |
| `WA_CAMPAIGN_UPDATE`                     | Wa campaign update                                                                                                                                                 | NOTICE   |
| `WA_CAMPAIGN_VARIANTS`                   | Wa campaign variants                                                                                                                                               | INFO     |
| `WA_CANCEL_SCHEDULED`                    | Wa cancel scheduled                                                                                                                                                | WARNING  |
| `WA_CANNED_CREATE`                       | Wa canned create                                                                                                                                                   | INFO     |
| `WA_CANNED_DELETE`                       | Wa canned delete                                                                                                                                                   | WARNING  |
| `WA_CANNED_UPDATE`                       | Wa canned update                                                                                                                                                   | NOTICE   |
| `WA_CAPI_DATASET_CONNECT`                | WhatsApp Conversions API dataset connected                                                                                                                         | NOTICE   |
| `WA_CAPI_RESEND`                         | WhatsApp conversion sent to Meta again                                                                                                                             | INFO     |
| `WA_CAPI_SETTINGS_UPDATE`                | WhatsApp Conversions API settings changed                                                                                                                          | NOTICE   |
| `WA_CHANNEL_SYNC`                        | Wa channel sync                                                                                                                                                    | INFO     |
| `WA_CHANNEL_TEST`                        | WhatsApp number connection tested                                                                                                                                  | INFO     |
| `WA_CHANNEL_USERNAME`                    | WhatsApp number's username set or changed                                                                                                                          | NOTICE   |
| `WA_CHANNEL_USERNAME_DELETE`             | WhatsApp number's username removed                                                                                                                                 | NOTICE   |
| `WA_CLEAR_CONVERSATION`                  | Wa clear conversation                                                                                                                                              | INFO     |
| `WA_COMMERCE_UPDATE`                     | WhatsApp catalog and cart settings changed                                                                                                                         | INFO     |
| `WA_CONTACTS_EXPORT`                     | Wa contacts export                                                                                                                                                 | WARNING  |
| `WA_CONTACT_ERASE`                       | Wa contact erase                                                                                                                                                   | INFO     |
| `WA_CONTACT_EXPORT`                      | Wa contact export                                                                                                                                                  | WARNING  |
| `WA_CONTACT_FIELD_CREATE`                | WhatsApp contact field made                                                                                                                                        | INFO     |
| `WA_CONTACT_FIELD_DELETE`                | WhatsApp contact field removed (its values stay)                                                                                                                   | NOTICE   |
| `WA_CONTACT_FIELD_UPDATE`                | WhatsApp contact field changed                                                                                                                                     | INFO     |
| `WA_CONTACT_MERGE`                       | WhatsApp duplicate contact merged                                                                                                                                  | WARNING  |
| `WA_CONTACT_SCORE_ADJUST`                | WhatsApp lead score changed by hand                                                                                                                                | INFO     |
| `WA_CONVERSATIONAL_AUTOMATION_UPDATE`    | WhatsApp ice breakers, commands or welcome message changed                                                                                                         | INFO     |
| `WA_CONVERSION_DELETE`                   | Wa conversion delete                                                                                                                                               | NOTICE   |
| `WA_CONVERSION_INGEST`                   | WhatsApp conversion reported by a website or CRM                                                                                                                   | INFO     |
| `WA_CONVERSION_RECORD`                   | Wa conversion record                                                                                                                                               | INFO     |
| `WA_CTWA_EXPORT`                         | Click-to-WhatsApp ad leads exported                                                                                                                                | WARNING  |
| `WA_DELETE_MESSAGES`                     | Wa delete messages                                                                                                                                                 | WARNING  |
| `WA_DISPLAY_NAME_DECISION`               | Meta's decision on a WhatsApp display name                                                                                                                         | NOTICE   |
| `WA_DISPLAY_NAME_REJECTED`               | WhatsApp display name rejected by Meta                                                                                                                             | WARNING  |
| `WA_DISPLAY_NAME_REQUEST`                | New WhatsApp display name requested                                                                                                                                | NOTICE   |
| `WA_FAQ_CREATE`                          | Wa faq create                                                                                                                                                      | INFO     |
| `WA_FAQ_DELETE`                          | Wa faq delete                                                                                                                                                      | WARNING  |
| `WA_FAQ_UPDATE`                          | Wa faq update                                                                                                                                                      | NOTICE   |
| `WA_FLOW_CLONE`                          | WhatsApp Flow duplicated as a new draft                                                                                                                            | INFO     |
| `WA_FLOW_CREATE`                         | Wa flow create                                                                                                                                                     | INFO     |
| `WA_FLOW_DELETE`                         | Wa flow delete                                                                                                                                                     | WARNING  |
| `WA_FLOW_DEPRECATE`                      | Wa flow deprecate                                                                                                                                                  | NOTICE   |
| `WA_FLOW_JSON_UPDATE`                    | Wa flow json update                                                                                                                                                | INFO     |
| `WA_FLOW_LIST_CREATE`                    | WhatsApp Flow choice list made                                                                                                                                     | INFO     |
| `WA_FLOW_LIST_DELETE`                    | WhatsApp Flow choice list deleted                                                                                                                                  | NOTICE   |
| `WA_FLOW_LIST_UPDATE`                    | WhatsApp Flow choice list changed                                                                                                                                  | INFO     |
| `WA_FLOW_PUBLISH`                        | Wa flow publish                                                                                                                                                    | NOTICE   |
| `WA_FLOW_SYNC`                           | Wa flow sync                                                                                                                                                       | INFO     |
| `WA_FLOW_UPDATE`                         | WhatsApp Flow settings changed                                                                                                                                     | NOTICE   |
| `WA_FORWARD_MESSAGES`                    | Wa forward messages                                                                                                                                                | INFO     |
| `WA_GROUP_CREATE`                        | WhatsApp group created                                                                                                                                             | NOTICE   |
| `WA_GROUP_DELETE`                        | WhatsApp group deleted (everyone in it removed)                                                                                                                    | WARNING  |
| `WA_GROUP_INVITE_RESET`                  | WhatsApp group invite link reset                                                                                                                                   | NOTICE   |
| `WA_GROUP_INVITE_SHARE`                  | WhatsApp group invite link sent to a contact                                                                                                                       | INFO     |
| `WA_GROUP_JOIN_ANSWER`                   | WhatsApp group join requests answered                                                                                                                              | NOTICE   |
| `WA_GROUP_MESSAGE_PIN`                   | WhatsApp group message pinned or unpinned                                                                                                                          | INFO     |
| `WA_GROUP_MESSAGE_SEND`                  | WhatsApp group message sent                                                                                                                                        | INFO     |
| `WA_GROUP_PARTICIPANTS_REMOVE`           | People removed from a WhatsApp group                                                                                                                               | WARNING  |
| `WA_GROUP_SYNC`                          | WhatsApp groups checked with WhatsApp                                                                                                                              | INFO     |
| `WA_GROUP_UPDATE`                        | WhatsApp group renamed or described                                                                                                                                | INFO     |
| `WA_IMPORT_CONTACTS`                     | Wa import contacts                                                                                                                                                 | INFO     |
| `WA_KEYWORD_RULE_CREATE`                 | Wa keyword rule create                                                                                                                                             | INFO     |
| `WA_KEYWORD_RULE_DELETE`                 | Wa keyword rule delete                                                                                                                                             | WARNING  |
| `WA_KEYWORD_RULE_UPDATE`                 | Wa keyword rule update                                                                                                                                             | NOTICE   |
| `WA_LINK_CREATE`                         | WhatsApp tracked link made                                                                                                                                         | INFO     |
| `WA_LINK_DELETE`                         | WhatsApp tracked link deleted                                                                                                                                      | NOTICE   |
| `WA_LINK_UPDATE`                         | WhatsApp tracked link changed (destination, label, campaign or switched off)                                                                                       | NOTICE   |
| `WA_MARK_UNREAD`                         | Wa mark unread                                                                                                                                                     | INFO     |
| `WA_MEDIA_ARCHIVE_RETRY`                 | Wa media archive retry                                                                                                                                             | INFO     |
| `WA_MEDIA_LIBRARY_CREATE`                | WhatsApp media library file saved                                                                                                                                  | INFO     |
| `WA_MEDIA_LIBRARY_DELETE`                | WhatsApp media library file deleted                                                                                                                                | NOTICE   |
| `WA_MEDIA_LIBRARY_SEND`                  | WhatsApp media library file sent in a chat                                                                                                                         | INFO     |
| `WA_MEDIA_LIBRARY_UPDATE`                | WhatsApp media library file renamed or captioned                                                                                                                   | INFO     |
| `WA_MEDIA_UPLOAD`                        | Wa media upload                                                                                                                                                    | INFO     |
| `WA_MM_CLOUD_API_MARKETING`              | Marketing templates switched on or off on the ordinary WhatsApp endpoint                                                                                           | WARNING  |
| `WA_MM_CREATIVE_FEATURES`                | WhatsApp creative optimisations changed for the account                                                                                                            | NOTICE   |
| `WA_MM_ROUTING_UPDATE`                   | WhatsApp marketing message routing changed                                                                                                                         | NOTICE   |
| `WA_MM_TERMS_SIGNED`                     | Marketing Messages API terms accepted                                                                                                                              | NOTICE   |
| `WA_MUTE_CONVERSATION`                   | Wa mute conversation                                                                                                                                               | INFO     |
| `WA_NOTE_CREATE`                         | Wa note create                                                                                                                                                     | INFO     |
| `WA_NOTE_DELETE`                         | Wa note delete                                                                                                                                                     | WARNING  |
| `WA_NOTE_UPDATE`                         | Wa note update                                                                                                                                                     | INFO     |
| `WA_OBA_REQUEST`                         | WhatsApp Official Business Account (blue tick) requested                                                                                                           | NOTICE   |
| `WA_PIN_CONVERSATION`                    | Wa pin conversation                                                                                                                                                | INFO     |
| `WA_PROFILE_PHOTO`                       | WhatsApp business profile photo changed                                                                                                                            | INFO     |
| `WA_PROFILE_UPDATE`                      | WhatsApp business profile changed                                                                                                                                  | NOTICE   |
| `WA_QR_CODE_CREATE`                      | WhatsApp QR code or chat link created                                                                                                                              | INFO     |
| `WA_QR_CODE_DELETE`                      | WhatsApp QR code or chat link deleted                                                                                                                              | NOTICE   |
| `WA_QR_CODE_UPDATE`                      | WhatsApp QR code's message changed                                                                                                                                 | INFO     |
| `WA_RECIPIENTS_EXPORT`                   | Wa recipients export                                                                                                                                               | WARNING  |
| `WA_REQUEST_CSAT`                        | Wa request csat                                                                                                                                                    | INFO     |
| `WA_SCHEDULE_MESSAGE`                    | Wa schedule message                                                                                                                                                | INFO     |
| `WA_SCORE_RULE_CREATE`                   | WhatsApp lead-scoring rule made                                                                                                                                    | INFO     |
| `WA_SCORE_RULE_DELETE`                   | WhatsApp lead-scoring rule deleted                                                                                                                                 | NOTICE   |
| `WA_SCORE_RULE_UPDATE`                   | WhatsApp lead-scoring rule changed                                                                                                                                 | INFO     |
| `WA_SEGMENT_CREATE`                      | Wa segment create                                                                                                                                                  | INFO     |
| `WA_SEGMENT_DELETE`                      | Wa segment delete                                                                                                                                                  | WARNING  |
| `WA_SEGMENT_UPDATE`                      | Wa segment update                                                                                                                                                  | NOTICE   |
| `WA_SEND_CONTACTS`                       | Wa send contacts                                                                                                                                                   | INFO     |
| `WA_SEND_FAQ_ANSWER`                     | WhatsApp FAQ answer sent by hand                                                                                                                                   | INFO     |
| `WA_SEND_FAQ_MENU`                       | WhatsApp FAQ menu sent by hand                                                                                                                                     | INFO     |
| `WA_SEND_INTERACTIVE`                    | Wa send interactive                                                                                                                                                | INFO     |
| `WA_SEND_LOCATION`                       | Wa send location                                                                                                                                                   | INFO     |
| `WA_SEND_MEDIA`                          | Wa send media                                                                                                                                                      | INFO     |
| `WA_SEND_MESSAGE`                        | Wa send message                                                                                                                                                    | INFO     |
| `WA_SEND_REACTION`                       | Wa send reaction                                                                                                                                                   | INFO     |
| `WA_SEND_SAVED_REPLY`                    | WhatsApp saved reply sent                                                                                                                                          | INFO     |
| `WA_SEND_TEMPLATE`                       | Wa send template                                                                                                                                                   | INFO     |
| `WA_SETTINGS_UPDATE`                     | Wa settings update                                                                                                                                                 | NOTICE   |
| `WA_SET_CONVERSATION_STATUS`             | Wa set conversation status                                                                                                                                         | NOTICE   |
| `WA_SET_LABELS`                          | Wa set labels                                                                                                                                                      | NOTICE   |
| `WA_SNOOZE_CONVERSATION`                 | Wa snooze conversation                                                                                                                                             | INFO     |
| `WA_START_CONVERSATION`                  | Wa start conversation                                                                                                                                              | INFO     |
| `WA_STAR_MESSAGE`                        | Wa star message                                                                                                                                                    | INFO     |
| `WA_SUPPRESSIONS_EXPORT`                 | Wa suppressions export                                                                                                                                             | WARNING  |
| `WA_SUPPRESSIONS_IMPORT`                 | Wa suppressions import                                                                                                                                             | NOTICE   |
| `WA_SUPPRESSION_ADD`                     | Wa suppression add                                                                                                                                                 | INFO     |
| `WA_SUPPRESSION_REMOVE`                  | Wa suppression remove                                                                                                                                              | WARNING  |
| `WA_TEMPLATE_CREATE`                     | Wa template create                                                                                                                                                 | INFO     |
| `WA_TEMPLATE_DELETE`                     | Wa template delete                                                                                                                                                 | WARNING  |
| `WA_TEMPLATE_DRAFT`                      | Wa template draft                                                                                                                                                  | INFO     |
| `WA_TEMPLATE_EDIT`                       | Wa template edit                                                                                                                                                   | NOTICE   |
| `WA_TEMPLATE_GROUP_CREATE`               | WhatsApp template group created                                                                                                                                    | INFO     |
| `WA_TEMPLATE_GROUP_DELETE`               | WhatsApp template group deleted                                                                                                                                    | NOTICE   |
| `WA_TEMPLATE_GROUP_UPDATE`               | WhatsApp template group changed                                                                                                                                    | INFO     |
| `WA_TEMPLATE_INSIGHTS_ENABLE`            | WhatsApp template analytics switched on (permanent at Meta)                                                                                                        | NOTICE   |
| `WA_TEMPLATE_MEDIA_UPLOAD`               | Wa template media upload                                                                                                                                           | INFO     |
| `WA_TEMPLATE_RECATEGORIZED`              | WhatsApp template recategorised by Meta                                                                                                                            | NOTICE   |
| `WA_TEMPLATE_SYNC`                       | Wa template sync                                                                                                                                                   | INFO     |
| `WA_TRANSCRIPT_EXPORT`                   | Wa transcript export                                                                                                                                               | WARNING  |
| `WA_UPDATE_CONTACT`                      | Wa update contact                                                                                                                                                  | NOTICE   |
| `WA_UPLOAD_SIGN`                         | Wa upload sign                                                                                                                                                     | INFO     |
| `WA_WEBHOOK_EVENT_REPROCESS`             | WhatsApp webhook event reprocessed                                                                                                                                 | NOTICE   |
| `WA_WEBHOOK_RESEND`                      | WhatsApp webhook delivery sent again                                                                                                                               | INFO     |
| `WA_WEBHOOK_STALE`                       | WhatsApp webhook silent (Meta stopped delivering)                                                                                                                  | WARNING  |
| `WA_WEBHOOK_TEST`                        | WhatsApp webhook tested                                                                                                                                            | INFO     |
| `WA_WELCOME_SEQUENCE_CREATE`             | WhatsApp ad welcome sequence created                                                                                                                               | INFO     |
| `WA_WELCOME_SEQUENCE_DELETE`             | WhatsApp ad welcome sequence deleted                                                                                                                               | NOTICE   |
| `WA_WELCOME_SEQUENCE_UPDATE`             | WhatsApp ad welcome sequence changed                                                                                                                               | INFO     |
| `WEBHOOKS_SUMMARY`                       | Provider webhooks, hourly summary                                                                                                                                  | INFO     |
| `WEBHOOK_RESEND`                         | Webhook delivery sent again                                                                                                                                        | INFO     |
| `WEBHOOK_SETTINGS_UPDATE`                | Webhook and API key limits changed                                                                                                                                 | WARNING  |
| `WEBHOOK_TEST`                           | Webhook tested                                                                                                                                                     | INFO     |

## Finance

Kept 8 years (LONG).

| Action                                    | What it records                                                     | Severity |
| ----------------------------------------- | ------------------------------------------------------------------- | -------- |
| `ACCEPT_CUSTOM_PLAN_OFFER`                | Accept custom plan offer                                            | INFO     |
| `ADMIN_CANCEL_SUBSCRIPTION`               | Admin cancel subscription                                           | WARNING  |
| `ADMIN_PAUSE_SUBSCRIPTION`                | Admin pause subscription                                            | NOTICE   |
| `ADMIN_RESUME_SUBSCRIPTION`               | Admin resume subscription                                           | NOTICE   |
| `ARCHIVE_COUPON`                          | Archive coupon                                                      | INFO     |
| `ARCHIVE_PLAN`                            | Archive plan                                                        | INFO     |
| `ASSIGN_QUOTE`                            | Assign quote                                                        | NOTICE   |
| `ASSISTED_HIRING_PROFILES_REORDERED`      | Assisted Hiring: Shortlist Reordered                                | INFO     |
| `BILLING_COUPON_CREATED`                  | Billing coupon created                                              | INFO     |
| `BILLING_DISPUTE_SYNCED`                  | Dispute recorded from Razorpay                                      | WARNING  |
| `BILLING_FRAUD_FLAG`                      | Billing fraud flag                                                  | WARNING  |
| `BILLING_INVOICE_VOIDED`                  | Billing invoice voided                                              | INFO     |
| `BILLING_MARK_PAID_MANUAL`                | Billing mark paid manual                                            | INFO     |
| `BILLING_ORDER_CREATED`                   | Billing order created                                               | INFO     |
| `BILLING_ORDER_EXPIRED`                   | Unpaid order expired                                                | INFO     |
| `BILLING_ORDER_RETRIED`                   | Billing order retried                                               | INFO     |
| `BILLING_PAYMENT_CAPTURED`                | Billing payment captured                                            | INFO     |
| `BILLING_PLAN_CREATED`                    | Billing plan created                                                | INFO     |
| `BILLING_REFUND_INITIATED`                | Billing refund initiated                                            | WARNING  |
| `BILLING_REFUND_REQUESTED`                | Billing refund requested                                            | WARNING  |
| `BILLING_REFUND_REQUEST_APPROVED`         | Refund request approved                                             | WARNING  |
| `BILLING_REFUND_REQUEST_CANCELLED`        | Billing refund request cancelled                                    | WARNING  |
| `BILLING_REFUND_REQUEST_CLOSED_BY_REFUND` | Refund request closed by a refund                                   | NOTICE   |
| `BILLING_REFUND_REQUEST_CREATED`          | Refund requested                                                    | NOTICE   |
| `BILLING_REFUND_REQUEST_REJECTED`         | Refund request rejected                                             | NOTICE   |
| `BILLING_REFUND_REQUEST_REVIEWED`         | Billing refund request reviewed                                     | WARNING  |
| `BILLING_REFUND_REQUEST_WITHDRAWN`        | Refund request withdrawn                                            | INFO     |
| `BILLING_SETTLEMENT_SYNCED`               | Settlement recorded from Razorpay                                   | INFO     |
| `BILLING_SUBSCRIPTION_CANCELLED`          | Billing subscription cancelled                                      | INFO     |
| `BILLING_SUBSCRIPTION_CHECKOUT_EXPIRED`   | Unpaid subscription checkout closed                                 | INFO     |
| `BILLING_SUBSCRIPTION_EXPIRED_UNPAID`     | Subscription ended after its renewals failed                        | WARNING  |
| `BILLING_SUBSCRIPTION_HALTED`             | Subscription halted                                                 | WARNING  |
| `BILLING_SUBSCRIPTION_RECONCILED`         | Subscription's next charge corrected from Razorpay                  | INFO     |
| `BILLING_USER_PLAN_GRANTED`               | Plan granted by staff                                               | WARNING  |
| `BILLING_WEBHOOK_PROCESSED`               | Razorpay event processed                                            | INFO     |
| `CANCEL_ORDER`                            | Cancel order                                                        | WARNING  |
| `CANCEL_PENDING_DOWNGRADE`                | Cancel pending downgrade                                            | WARNING  |
| `CANCEL_SUBSCRIPTION`                     | Cancel subscription                                                 | WARNING  |
| `COUPON_APPLIED`                          | Coupon applied                                                      | INFO     |
| `CREATE_BILLING_ADDRESS`                  | Create billing address                                              | INFO     |
| `CREATE_COUPON`                           | Create coupon                                                       | INFO     |
| `CREATE_CUSTOM_PLAN_OFFER`                | Create custom plan offer                                            | INFO     |
| `CREATE_ORDER`                            | Create order                                                        | INFO     |
| `CREATE_PLAN`                             | Create plan                                                         | INFO     |
| `CREATE_SUBSCRIPTION`                     | Create subscription                                                 | INFO     |
| `DECLINE_GST_INVOICE_REQUEST`             | GST invoice request declined                                        | NOTICE   |
| `DELETE_BILLING_ADDRESS`                  | Delete billing address                                              | WARNING  |
| `ENTITLEMENT_EXPIRED`                     | Plan access expired                                                 | INFO     |
| `FORCE_CANCEL_ORDER`                      | Force cancel order                                                  | WARNING  |
| `GRANT_ENTITLEMENT`                       | Grant entitlement                                                   | NOTICE   |
| `INITIATE_REFUND`                         | Initiate refund                                                     | WARNING  |
| `ISSUE_GST_INVOICE`                       | Invoice re-issued with GSTIN                                        | NOTICE   |
| `LINK_QUOTE_ACCOUNT`                      | Quote linked to an account                                          | NOTICE   |
| `MARK_ORDER_PAID`                         | Mark order paid                                                     | INFO     |
| `MARK_QUOTE_CONTACTED`                    | Mark quote contacted                                                | INFO     |
| `PAUSE_SUBSCRIPTION`                      | Pause subscription                                                  | NOTICE   |
| `PLAN_CHANGE_HISTORY`                     | Plan change history                                                 | INFO     |
| `PLAN_VERSION_HISTORY`                    | Plan version history                                                | INFO     |
| `PUBLISH_PLAN`                            | Publish plan                                                        | INFO     |
| `QUOTE_ACCOUNT_LINKED`                    | Guest quote linked to an account                                    | INFO     |
| `REGENERATE_INVOICE_PDF`                  | Regenerate invoice pdf                                              | INFO     |
| `REJECT_QUOTE`                            | Reject quote                                                        | WARNING  |
| `REMOVE_PAYMENT_METHOD`                   | Remove payment method                                               | WARNING  |
| `REORDER_CURATED_LISTINGS`                | Reorder curated listings                                            | INFO     |
| `REQUEST_GST_INVOICE`                     | GST invoice requested                                               | INFO     |
| `RESUME_SUBSCRIPTION`                     | Resume subscription                                                 | NOTICE   |
| `RETRY_PAYMENT_CAPTURE`                   | Retry payment capture                                               | INFO     |
| `REVOKE_ENTITLEMENT`                      | Revoke entitlement                                                  | WARNING  |
| `SCHEDULE_DOWNGRADE`                      | Schedule downgrade                                                  | INFO     |
| `SET_DEFAULT_BILLING_ADDRESS`             | Set default billing address                                         | NOTICE   |
| `SET_DEFAULT_PAYMENT_METHOD`              | Set default payment method                                          | NOTICE   |
| `SUBMIT_ASSISTED_HIRING_QUOTE`            | Assisted Hiring quote submitted                                     | INFO     |
| `SUBMIT_QUOTE_REQUEST`                    | Submit quote request                                                | INFO     |
| `SUBSCRIPTION_HISTORY`                    | Subscription history                                                | INFO     |
| `SYNC_SETTLEMENTS`                        | Sync settlements                                                    | INFO     |
| `TOGGLE_SUBSCRIPTION_AUTORENEW`           | Toggle subscription autorenew                                       | INFO     |
| `UPDATE_BILLING_ADDRESS`                  | Update billing address                                              | NOTICE   |
| `UPDATE_COUPON`                           | Update coupon                                                       | NOTICE   |
| `UPDATE_PLAN`                             | Update plan                                                         | NOTICE   |
| `UPGRADE_PLAN`                            | Upgrade plan                                                        | INFO     |
| `VERIFY_ORDER_PAYMENT`                    | Verify order payment                                                | INFO     |
| `VOID_INVOICE`                            | Void invoice                                                        | WARNING  |
| `WA_FAQ_REORDER`                          | Wa faq reorder                                                      | INFO     |
| `WA_MAX_PRICE_AGREEMENT_REQUEST`          | WhatsApp max-price agreement sent for signature                     | NOTICE   |
| `WA_TEMPLATE_OPTIMIZATION_UPDATE`         | WhatsApp marketing template's optimisation or maximum price changed | NOTICE   |
| `WITHDRAW_CUSTOM_PLAN_OFFER`              | Custom plan offer withdrawn                                         | NOTICE   |

## User actions

Kept 3 years (STANDARD).

| Action                                       | What it records                                            | Severity |
| -------------------------------------------- | ---------------------------------------------------------- | -------- |
| `APPLICATION_SELECT`                         | Application Select                                         | INFO     |
| `APPLICATION_SHORTLIST`                      | Application Shortlist                                      | INFO     |
| `APPLICATION_STATUS_UPDATE`                  | Application status changed                                 | NOTICE   |
| `APPLICATION_SUBMIT`                         | Applied to a job                                           | INFO     |
| `APPLICATION_WITHDRAW`                       | Application withdrawn                                      | INFO     |
| `ASSISTED_HIRING_CALL_PREFERENCES_SET`       | Assisted hiring call preferences set                       | INFO     |
| `ASSISTED_HIRING_CLOSE`                      | Assisted hiring close                                      | NOTICE   |
| `ASSISTED_HIRING_EMPLOYER_BRIEF_UPDATE`      | Assisted hiring brief updated by the employer              | INFO     |
| `ASSISTED_HIRING_EMPLOYER_MESSAGE`           | Assisted hiring message from the employer                  | INFO     |
| `ASSISTED_HIRING_EMPLOYER_ROLE_BRIEF_UPDATE` | Assisted hiring role's brief updated by the employer       | INFO     |
| `ASSISTED_HIRING_MORE_PROFILES_REQUEST`      | Assisted hiring more profiles request                      | INFO     |
| `ASSISTED_HIRING_PROFILE_FEEDBACK`           | Assisted hiring profile feedback                           | INFO     |
| `ASSISTED_HIRING_RATE`                       | Assisted hiring rate                                       | INFO     |
| `CANDIDATE_ANONYMOUS_SET`                    | Anonymous profile turned on or off                         | NOTICE   |
| `CANDIDATE_LIST_ADD`                         | Candidates added to a list                                 | INFO     |
| `CANDIDATE_LIST_CREATE`                      | Candidate list create                                      | INFO     |
| `CANDIDATE_LIST_DELETE`                      | Candidate list delete                                      | NOTICE   |
| `CANDIDATE_LIST_NOTES_UPDATE`                | Candidate list notes update                                | INFO     |
| `CANDIDATE_LIST_REMOVE`                      | Candidate removed from a list                              | INFO     |
| `CANDIDATE_LIST_UPDATE`                      | Candidate list update                                      | INFO     |
| `COMPANY_COVER_REMOVE`                       | Company cover remove                                       | INFO     |
| `COMPANY_COVER_UPLOAD`                       | Company cover upload                                       | INFO     |
| `COMPANY_JOIN_REQUEST_EXPIRED`               | Request to join a company expired                          | INFO     |
| `COMPANY_LOGO_REMOVE`                        | Company logo remove                                        | INFO     |
| `COMPANY_LOGO_UPLOAD`                        | Company logo upload                                        | INFO     |
| `COMPANY_OFFICE_PHOTO_ADD`                   | Office photo added                                         | INFO     |
| `COMPANY_OFFICE_PHOTO_EDIT`                  | Office photo caption edited                                | INFO     |
| `COMPANY_OFFICE_PHOTO_REMOVE`                | Office photo removed                                       | INFO     |
| `COMPANY_OFFICE_PHOTO_REORDER`               | Office photos reordered                                    | INFO     |
| `COMPANY_REVIEW_DELETE`                      | Company review deleted                                     | NOTICE   |
| `COMPANY_REVIEW_EMPLOYER_REPORT`             | Company review reported by the employer                    | NOTICE   |
| `COMPANY_REVIEW_REPORT`                      | Company review reported                                    | NOTICE   |
| `COMPANY_REVIEW_SUBMIT`                      | Company review submitted                                   | INFO     |
| `COMPANY_REVIEW_VOTE`                        | Company review voted on                                    | INFO     |
| `CONNECT_REQUEST_CREATE`                     | Employer asked an anonymous candidate to connect           | INFO     |
| `CONNECT_REQUEST_RESPOND`                    | Candidate accepted or declined a request to connect        | NOTICE   |
| `CONNECT_REQUEST_WITHDRAW`                   | Employer withdrew a request to connect                     | INFO     |
| `CONTACT_MESSAGE_SUBMIT`                     | Contact form sent                                          | INFO     |
| `DEVICE_PUSH_TOKEN_REGISTER`                 | Push device registered                                     | INFO     |
| `DEVICE_PUSH_TOKEN_REMOVE`                   | Push device removed                                        | INFO     |
| `DEVICE_WEB_PUSH_SUBSCRIBE`                  | Browser notifications on                                   | INFO     |
| `DEVICE_WEB_PUSH_UNSUBSCRIBE`                | Browser notifications off                                  | INFO     |
| `EXTERNAL_JOB_APPLICATION_TRACK`             | External job application marked                            | INFO     |
| `EXTERNAL_JOB_REPORT`                        | External job reported                                      | NOTICE   |
| `FOLLOW_COMPANY`                             | Company followed                                           | INFO     |
| `HIRING_ENQUIRY_SUBMIT`                      | Hiring enquiry sent                                        | INFO     |
| `JOB_ALERT_CREATE`                           | Job alert create                                           | INFO     |
| `JOB_ALERT_DELETE`                           | Job alert delete                                           | INFO     |
| `JOB_ALERT_STAGE_SET`                        | Stage alerts turned on or off                              | INFO     |
| `JOB_ALERT_UPDATE`                           | Job alert update                                           | INFO     |
| `JOB_CLOSE`                                  | Job Close                                                  | INFO     |
| `JOB_CREATE`                                 | Job Create                                                 | INFO     |
| `JOB_EXPIRED`                                | Job closed at its closing date                             | INFO     |
| `JOB_HR_CONTACT_REVEAL`                      | HR contact reveal (refused)                                | NOTICE   |
| `JOB_HR_CONTACT_REVEALED`                    | HR Number Revealed                                         | NOTICE   |
| `JOB_OFFLINE_HIRES_UPDATE`                   | Job offline hires update                                   | INFO     |
| `JOB_PUBLISHED_ON_SCHEDULE`                  | Job published at its scheduled time                        | INFO     |
| `JOB_REVIEW_AUTO_APPROVED`                   | Job went live without review: its company was verified     | INFO     |
| `JOB_REVIEW_WITHDRAW`                        | Job taken back from review by the employer                 | INFO     |
| `JOB_SAVE_TOGGLE`                            | Job saved or unsaved                                       | INFO     |
| `JOB_SENT_TO_REVIEW`                         | Scheduled job sent for review: its company is not verified | INFO     |
| `JOB_TEMPLATE_CREATE`                        | Job template create                                        | INFO     |
| `JOB_TEMPLATE_DELETE`                        | Job template delete                                        | INFO     |
| `JOB_TEMPLATE_UPDATE`                        | Job template update                                        | INFO     |
| `JOB_UPDATE`                                 | Job Update                                                 | NOTICE   |
| `PROFILE_AVATAR_REMOVE`                      | Profile photo removed                                      | INFO     |
| `PROFILE_AVATAR_UPLOAD`                      | Profile photo uploaded                                     | INFO     |
| `PROFILE_UPDATE`                             | Profile Update                                             | NOTICE   |
| `RESUME_DELETE`                              | Resume delete                                              | WARNING  |
| `RESUME_DESIGN_CREATE`                       | Resume version created                                     | INFO     |
| `RESUME_DESIGN_DELETE`                       | Resume version deleted                                     | INFO     |
| `RESUME_GENERATE`                            | Resume PDF made                                            | INFO     |
| `RESUME_PARSE`                               | Resume parsed                                              | INFO     |
| `RESUME_PDF_REMOVE`                          | Resume version PDF removed                                 | INFO     |
| `RESUME_UPLOAD`                              | Resume Upload                                              | NOTICE   |
| `RESUME_USE_GENERATED`                       | Generated resume chosen                                    | INFO     |
| `REVIEW_FRAUD_FLAG`                          | Review fraud flag                                          | WARNING  |
| `SAVED_CANDIDATES_BULK_REMOVE`               | Saved candidates removed in bulk                           | INFO     |
| `SAVED_CANDIDATES_BULK_SAVE`                 | Candidates saved in bulk                                   | INFO     |
| `SAVED_CANDIDATE_NOTES_UPDATE`               | Saved candidate notes update                               | INFO     |
| `SAVED_CANDIDATE_TOGGLE`                     | Saved candidate toggle                                     | INFO     |
| `SAVED_SEARCH_CREATE`                        | Saved search create                                        | INFO     |
| `SAVED_SEARCH_DELETE`                        | Saved search delete                                        | INFO     |
| `SAVED_SEARCH_UPDATE`                        | Saved search update                                        | INFO     |
| `TEAM_PREFERENCES_UPDATE`                    | Team notification preferences changed                      | INFO     |
| `TICKET_CLOSE`                               | Support ticket closed                                      | INFO     |
| `TICKET_CLOSED_AUTOMATICALLY`                | Ticket closed automatically                                | INFO     |
| `TICKET_CREATE`                              | Support ticket opened                                      | INFO     |
| `TICKET_MESSAGE_ADD`                         | Support ticket message                                     | INFO     |
| `TICKET_REOPEN`                              | Support ticket reopened                                    | INFO     |
| `TICKET_SATISFACTION`                        | Support ticket rated                                       | INFO     |
| `UNFOLLOW_COMPANY`                           | Company unfollowed                                         | INFO     |
| `VENDOR_EMPLOYER_CONNECT`                    | Employer contact unlock (vendor)                           | NOTICE   |
| `VENDOR_EMPLOYER_CONNECTED`                  | Vendor connected with an employer                          | NOTICE   |
| `VENDOR_HIRE_OUTCOME`                        | Vendor: Hire Recorded / Answered                           | INFO     |
| `VENDOR_HIRE_RESTORE`                        | Vendor: Recorded Hire Restored                             | NOTICE   |
| `VENDOR_HIRE_VOID`                           | Vendor: Recorded Hire Removed                              | WARNING  |
| `VENDOR_JOB_CONTACT_REVEAL`                  | Job contact revealed (vendor)                              | NOTICE   |
| `VENDOR_JOB_CONTACT_REVEALED`                | Vendor job contact revealed                                | INFO     |
| `VENDOR_JOB_SAVE`                            | Vendor job save                                            | INFO     |
| `VENDOR_JOB_UNSAVE`                          | Vendor job unsave                                          | INFO     |
| `VENDOR_LEADS_MATCH_SEND`                    | Vendor leads match send                                    | INFO     |
| `VENDOR_LEAD_EXPIRED`                        | Vendor lead expired unanswered                             | INFO     |
| `VENDOR_LEAD_RESPOND`                        | Vendor lead respond                                        | INFO     |
| `VENDOR_LEAD_SEND`                           | Vendor lead send                                           | INFO     |
| `VENDOR_LOGO_UPLOAD`                         | Vendor logo upload                                         | INFO     |
| `VENDOR_PROFILE_UPSERT`                      | Vendor profile upsert                                      | INFO     |
| `VENDOR_REVIEW_DELETE`                       | Vendor review delete                                       | WARNING  |
| `VENDOR_REVIEW_UPSERT`                       | Vendor review upsert                                       | INFO     |
| `VENDOR_VERIFY`                              | Vendor verify                                              | INFO     |
| `VENDOR_VISIBILITY`                          | Vendor visibility                                          | INFO     |
| `VENDOR_VISIBILITY_SET`                      | Vendor visibility set                                      | INFO     |
| `VERIFICATION_REQUEST`                       | Verification requested                                     | INFO     |
| `VERIFICATION_RESUBMIT`                      | Verification resubmitted                                   | INFO     |

## Data access

Kept 1 year (SHORT).

| Action                       | What it records                            | Severity |
| ---------------------------- | ------------------------------------------ | -------- |
| `ADMIN_DATA_VIEWED`          | Staff viewed personal data                 | INFO     |
| `ADMIN_FILE_DOWNLOADED`      | Staff downloaded a file with personal data | NOTICE   |
| `AUDIT_LOG_ENTRY_VIEWED`     | Audit entry opened                         | INFO     |
| `AUDIT_LOG_HISTORY_VIEWED`   | Audit history opened                       | INFO     |
| `AUDIT_LOG_VIEWED`           | Audit log searched                         | INFO     |
| `EMAIL_ATTACHMENT_DOWNLOAD`  | Staff opened an inbound email attachment   | NOTICE   |
| `EXPORT_FILE_DOWNLOAD`       | Candidate or CV export downloaded          | NOTICE   |
| `INVOICE_PDF_DOWNLOAD`       | Invoice PDF opened                         | INFO     |
| `RESUME_DOWNLOAD`            | Resume download                            | INFO     |
| `RESUME_DOWNLOAD_OWN`        | Candidate opened their own resume          | INFO     |
| `VERIFICATION_DOCUMENT_VIEW` | Verification Document Opened               | INFO     |
| `VIEW_COMPANY_FOLLOWERS`     | View company followers                     | INFO     |
| `VIEW_FOLLOW_STATS`          | View follow stats                          | INFO     |
| `VIEW_USER_FOLLOWING`        | View user following                        | INFO     |
| `WA_MARK_READ`               | Wa mark read                               | INFO     |
| `WA_MEDIA_VIEW`              | Wa media view                              | INFO     |
| `WA_WEBHOOK_DELIVERY_VIEW`   | WhatsApp webhook delivery opened           | INFO     |
| `WA_WEBHOOK_EVENT_VIEW`      | Raw WhatsApp webhook event opened          | INFO     |

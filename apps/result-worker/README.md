# Result worker

This is a separately deployable service within the same repository. It will receive authenticated jobs from the web backend and may contact only explicitly approved official university result hosts.

Do not accept arbitrary URLs from students. Validate redirects and resolved IP addresses. Use header-only service authentication. Keep CAPTCHA handling manual and auditable. Worker implementation is pending security review and porting from the supplied backup.

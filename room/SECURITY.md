# Privacy and deployment

This is a viewer for a room you operate. A radio login is **not** a web login:
anyone who can load the viewer can read its public API. Start on loopback.
Only enable real room text after the operator and participating members agree
to that audience. Use an authenticated HTTPS reverse proxy for a members-only
web view. Pass the same access policy to the HTML, all API routes and assets.

- Demo is the default. It consumes no hardware, brokers, accounts or credentials.
- Serial mode opens one named local device. The viewer never issues radio
  commands or sends messages. Some USB drivers may briefly toggle control lines
  on open; don't attach it to a port another service is using.
- Only explicit schema-v1 room export events are accepted. Console logs, private
  messages, diagnostic text, raw payloads, coordinates, secrets and unknown
  event types are not passed through. The serial source is trusted local input,
  not a mechanism to authenticate a remote sender.
- Room text is disabled in serial mode unless explicitly enabled. When enabled,
  the **contents of accepted room posts are visible**, including anything a
  participant types about themselves. This is not automatic content redaction.
- Heard radios use per-process pseudonyms. Recent data stays in bounded memory;
  no transcript, raw serial feed, visitor analytics, or database is bundled or
  written by the app. Browsers, proxies and people can still retain copies.
- Static serving is limited to the interface directory. There are no remote
  configuration, publish or send endpoints, and no application credentials to
  distribute. Don't expose a raw serial bridge, firmware build folder, or
  reverse-proxy administration interface.

To report a problem, contact the repository owner privately. Use invented
events and redact room text, locations, radio identities and credentials.
Do not attach raw serial logs or real device images to public issues.

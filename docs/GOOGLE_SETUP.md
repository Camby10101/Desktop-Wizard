# Setting up Google sign-in

Desktop Wizard's **Mail** page reads the person's Gmail, and its **Google apps** page opens Google's
apps in their account. Both need people to sign in to Google, and for that Google needs to know
the app: a **Google Cloud project** with an **OAuth client** for a desktop app. Its client ID goes
in the edition's folder (step 4). Until then, the Mail page says it needs a Google client ID, and the Google apps
page still works, just without opening the apps in a particular account.

It takes about 15 minutes, in the [Google Cloud console](https://console.cloud.google.com/), with
any Google account. Nothing here costs money.

## How it fits together

```
 Desktop Wizard ── 1. sign in (system browser, PKCE) ───▶ Google
                ◀─ code, to http://127.0.0.1:<port>
                ── 2. swap the code ───────────────────▶ Google
                ◀─ access token (an hour) + refresh token
                ── 3. read the inbox (read-only) ──────▶ Gmail API
```

- People sign in in their own browser, on Google's own page; the app never sees their password.
  Google sends the browser back to a one-off address on the PC (`127.0.0.1`, a port picked for
  that sign-in), where the app is listening, and the app finishes the sign-in with PKCE, so a code
  caught by anything else is useless.
- The app asks for `openid`, `email`, `profile` and `gmail.readonly`: who they are, and **reading**
  their mail. It can't send, delete, label or mark anything.
- It keeps the refresh token on the PC, encrypted so only that Windows user can read it
  (`%APPDATA%\Desktop Wizard\google.bin`), and gets a fresh access token from it each hour. Tokens
  never reach the app's pages. **Sign out of Google** in Settings deletes it and tells Google to
  end the app's access.
- Mail goes straight from Gmail to the PC. There's no server of ours in between.

## 1. Make a project and turn on the Gmail API

1. In the Google Cloud console, open the project picker at the top and select **New project**.
   Name it (say, `Desktop Wizard`) and **Create**. Make sure it's the selected project.
2. Go to **APIs & Services** → **Library**, search for **Gmail API**, open it and select
   **Enable**.

Without this, signing in works but the Mail page says Gmail isn't turned on for the app's project.

## 2. Describe the app to Google (the consent screen)

Go to **Google Auth Platform** (in the menu, or search the console for "OAuth consent screen").
If it asks you to get started:

1. **App information:** the app name people will see when they sign in (`Desktop Wizard`) and a
   support email.
2. **Audience:** **External** (anyone with a Google account), unless everyone who will use it is
   in your own Google Workspace organisation, in which case **Internal** (see
   [Who can sign in](#who-can-sign-in) below).
3. **Contact information:** your email, for Google to reach you about the project.
4. Agree to the user data policy and **Create**.

Then:

1. **Data Access** → **Add or remove scopes**: tick `.../auth/userinfo.email`,
   `.../auth/userinfo.profile` and `openid`, and add `https://www.googleapis.com/auth/gmail.readonly`
   (search for it, or paste it into **Manually add scopes**). **Update**, then **Save**. Gmail's
   read-only scope is a _restricted_ scope; see [Who can sign in](#who-can-sign-in).
2. **Audience** → **Test users** → **Add users**: the Google accounts that will use the app while
   it's in testing (up to 100), including your own. **Save**.

## 3. Make the OAuth client

1. **Clients** (in Google Auth Platform) → **Create client**.
2. **Application type:** **Desktop app**. Name it (`Desktop Wizard for Windows`) and **Create**.
3. Copy the **Client ID** (`….apps.googleusercontent.com`) and the **Client secret**. Google may
   only show the secret this once: copy it now, or download the JSON.

A desktop app's "client secret" isn't really secret: anyone can pull it out of an installed app,
and Google knows that. What protects the sign-in is PKCE and the loopback address. It's fine for
it to be in the installer.

## 4. Give them to Desktop Wizard

Put them in `tenants/desktop-wizard/google.local.json` (or in your own edition's folder), a file
of their own that git ignores:

```json
{
  "clientId": "1234567890-abc123.apps.googleusercontent.com",
  "clientSecret": "GOCSPX-…"
}
```

The build reads it in place of `tenant.json`'s `google` (`electron.vite.config.ts`), so the client
goes into the installer but not into the repository. That matters for a public repository: even
though the secret isn't really secret, GitHub blocks a push that contains one, and scanners flag
it. Keep a copy somewhere safe, such as a password manager, to build on another PC. A build
without the file (GitHub's Mac build, say) uses `tenant.json`'s `google`, which is empty for this
edition, so its Mail page says signing in isn't set up.

In a private repository you can put them straight in `tenant.json` instead:

```json
"google": { "clientId": "….apps.googleusercontent.com", "clientSecret": "GOCSPX-…" }
```

Rebuild (`npm run dist`) or restart `npm run dev`.

For a development copy you can leave `tenant.json` alone and give a dev run its own client in a
file named by `DESKTOP_ASSIST_DEV_CONFIG` (dev runs only; an installed copy ignores it):

```json
{ "google": { "clientId": "…apps.googleusercontent.com", "clientSecret": "GOCSPX-…" } }
```

```powershell
$env:DESKTOP_ASSIST_DEV_CONFIG = "$HOME\desktop-wizard-dev.json"; npm run dev
```

## Checking it works

1. Open the panel and select the **Mail** icon, then **Sign in with Google**. Your browser opens
   Google's sign-in.
2. Choose a test user's account. While the app is in testing, Google warns that it hasn't verified
   the app: select **Continue**. Allow it to see your email messages.
3. The browser says you're signed in to Desktop Wizard and can close the tab. The panel comes back
   on the Mail page with your inbox, and Settings says **Signed in to Google as …**.

## Who can sign in

Reading Gmail is one of Google's **restricted** scopes, so who can use the app depends on the
project's **Audience**:

- **External, Testing** (where this guide leaves it): only the test users you added (up to 100)
  can sign in, after Google's "hasn't verified this app" warning. Google ends a testing app's
  sign-ins after **7 days**, so each person is asked to sign in again about once a week (the Mail
  page says "Your Google sign-in has ended… Sign in again"). Good for yourself, family or a small
  group.
- **Internal** (Google Workspace organisations only): everyone in the organisation can sign in,
  with no warning, no test-user list and no weekly sign-in. No verification is needed.
- **External, In production**: anyone can sign in, but only once Google has **verified** the app
  for the restricted scope. That's Google's restricted-scope review: a privacy policy and homepage
  on a domain you own, a video of the app using the scope, and possibly an independent security
  assessment, renewed yearly. See Google's
  [restricted scope verification](https://support.google.com/cloud/answer/13464325) pages before
  you plan on it. Until it's verified, putting the app in production shows the warning to everyone
  and is capped at 100 users.

The Google apps page and Ask don't depend on any of this: only Mail reads anything from Google.

## When it goes wrong

- **The Mail page says signing in with Google isn't set up in this copy:** the build found no
  client ID, in `google.local.json` or in `tenant.json`. Add it (step 4) and rebuild.
- **"Access blocked: … has not completed the Google verification process" or "access_denied":**
  that account isn't a test user. Add it (step 2) or move the project to Internal.
- **"Gmail isn't turned on for this app's Google Cloud project":** enable the Gmail API (step 1) in
  the same project as the client, and wait a minute.
- **"Your Google sign-in has ended":** the 7-day limit of a testing project, or the person removed
  the app's access in their Google account. Signing in again fixes it.
- **The browser says it couldn't connect to 127.0.0.1:** the sign-in took longer than five minutes,
  or the panel's **Cancel** was pressed. Start it again from the panel.
- **The Mail page says you didn't let it read your email:** the person unticked the Gmail
  permission on Google's page. **Sign in again** and tick it.

Problems are logged to `%APPDATA%\Desktop Wizard\logs\desktop-wizard.log`, with what Google said,
but never tokens or anyone's mail.

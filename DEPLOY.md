# Button Experiment Deployment

This site must be hosted as a Node app, not as static HTML, because chat, timer, button presses, mutes, CA, and admin settings are shared through `server.js`.

## URLs

- Public site: `/` or `/user`
- Admin panel: set with `ADMIN_PATH`, default `/admin-panel`

Point your domain at the Node app. Visitors only need the root domain, for example:

```text
https://yourdomain.com/
```

Keep the admin panel unlisted and password protected:

```text
https://yourdomain.com/admin-panel
```

If you want a different hidden admin URL, set:

```text
ADMIN_PATH=/your-secret-admin-url
```

## Required Environment Variables

Set these on your host:

```text
ADMIN_PASSWORD=change-this-before-going-live
SESSION_SECRET=use-a-long-random-string
```

Optional:

```text
PORT=3000
ADMIN_PATH=/admin-panel
```

## Start Command

```text
npm start
```

or:

```text
node server.js
```

## Hosting Notes

Use a host that runs Node servers, such as Render, Railway, Fly.io, DigitalOcean, or a VPS.

The app saves shared state to `shared-state.json`. On hosts with ephemeral disks, state can reset when the service restarts or redeploys. For production, use a persistent disk or upgrade the server to store state in a database.

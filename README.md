# moveout

**Move your app out of Lovable without finding out in production what broke.**

You export the code, deploy it to Vercel, and the home page works. Then a customer refreshes an inner page and gets a 404, the photos are broken, "Continue with Google" does nothing, and the AI chat is down. moveout finds all of that before you deploy, fixes the code, and writes you a checklist for the rest.

<img src="assets/demo.svg" alt="moveout lists six things that stop working outside Lovable, such as uploaded files, AI features and Google sign-in, and says which ones it can fix" width="808">

Run it in your project folder. This only looks, it changes nothing:

```bash
npx github:waji200/moveout
```

Then let it fix what it can. Commit first, so you can see every edit:

```bash
npx github:waji200/moveout --fix --from https://your-app.lovable.app
```

## What it finds, and what `--fix` does

| Tied to Lovable | What you'd notice | `--fix` |
| --- | --- | --- |
| Files uploaded in the editor (`/__l5e/assets-v1/...`) | Broken images | Copies them from your live site into `public/`, at the same address |
| AI through `ai.gateway.lovable.dev` | AI features fail | Points the calls at OpenRouter or Vercel AI Gateway, same models and request format |
| Google, Apple and Microsoft sign-in | The button fails on your domain | Swaps Lovable's login service for your own Supabase. Your pages don't change |
| Hosting setup | 404 when a page is refreshed | Adds the fallback route, or updates the build config for TanStack Start apps |
| Editor code (`lovable-tagger`, `gptengineer.js`) | Nothing, it's dead weight | Removes it |
| Lovable's share picture | Your link shows their logo in WhatsApp | Removes the tags |
| Emails, connectors, workflows, scheduled jobs, old addresses | They stop, or call the old project | Explained step by step in `MOVING.md` |
| Secret keys behind `VITE_` | Anyone can read them, today | Tells you which, and what to do |

`MOVING.md` is written from your code, so it names your own storage buckets, Edge Functions, secrets and jobs, in the order to deal with them.

## Good to know

- **Undo is one command.** `--fix` refuses to run with uncommitted changes, so `git diff` shows exactly what it did.
- **Your keys stay put.** It never copies keys out of `.env`, and it sends nothing anywhere. The only network request is to the address you give with `--from`.
- **It moves code, not data.** Exporting the database and copying storage files is in the checklist, because those need your login.
- **Keep the Lovable project until you're done.** The uploaded files disappear with it.
- It reads React + Vite projects and the newer TanStack Start ones.

## Options

```
moveout [folder]          list what ties the app to Lovable. Changes nothing.
moveout [folder] --fix    fix what can be fixed and write MOVING.md

--from <url>              copy your uploaded files from the live Lovable site
--host <name>             vercel (default), netlify, cloudflare or other
--ai <name>               openrouter (default) or vercel, for AI features
--force                   run --fix even with uncommitted changes
--check                   exit with 1 if anything still depends on Lovable
--json                    print the findings as JSON
```

Needs Node.js 20.11 or newer.

## How it's tested

[`test/fixtures/corner-bakery`](test/fixtures/corner-bakery) is a small bakery app written the way Lovable writes them. CI builds and type-checks it, runs `moveout --fix` on it, then builds and type-checks it again. The rules come from Lovable's own npm packages and from the pull requests people opened to fix these problems by hand.

Something in your app it missed? Open an issue with the line of code. Each check is one short function in [`src/checks.js`](src/checks.js).

Want someone to move your app out of Lovable for you? [Hire me on Upwork](https://www.upwork.com/freelancers/~01bb8851350d60c242).

## Licence

MIT © [Wajahat Baig](https://github.com/waji200). Not affiliated with Lovable.

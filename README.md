# Personal Site

Website for my portfolio and blog.

I'm using Cursor to generate the overarching structure of the site because I need more AI practice and I find frontend dev to be annoying

## Assets

Large files like models, sounds, sprites and compiled games stay out of git.
`assets.json` lists them, Cloudflare R2 stores them, and `npm run dev` and
`npm run build` download them into `public/assets`, which git ignores. A build
stops if a file is missing.

Demos load them by path, like `/assets/2-slop-2-gunner/boom.ogg`.

### Add or replace a file

```sh
npm run assets:push -- ~/Downloads/boom.ogg --demo 2-slop-2-gunner
```

This asks for the license, author and link, uploads the file and adds it to
`assets.json`. Commit that file to finish. Several files or a whole folder work
too. `--as robot.glb` picks another name, and `--license`, `--author` and
`--source` skip the questions.

It needs a key once: copy `.env.example` to `.env` and fill it in.

### Add a file by link

Without a computer at hand, add an entry to `assets.json` instead:

```json
"2-slop-2-gunner/boom.ogg": {
  "link": "https://example.com/files/boom.ogg",
  "license": "CC-BY-4.0",
  "author": "Jane Doe",
  "source": "https://example.com/boom"
}
```

`link` is the file itself, `source` the page about it. For a zip, use a folder
name that ends in a slash, like `"2-slop-2-gunner/aliens/"`. The workflow replaces
it with an entry per file, and you can delete the ones you don't need. After a push, the Assets
workflow on GitHub uploads it and commits the checksum. The first Cloudflare
build fails because the file isn't there yet, and that commit starts a new one.

### Remove a file

Delete its entry from `assets.json`. The copy in R2 stays, because older
branches and deployments might still use it.

### Large files

Cloudflare Pages refuses files over 25 MiB. Those keep the same path, but
visitors get redirected to R2. For that, the `personal-site-assets` bucket needs
this CORS policy once, under Settings in the Cloudflare dashboard:

```json
[{ "AllowedOrigins": ["*"], "AllowedMethods": ["GET", "HEAD"] }]
```

### The workflow

`.github/workflows/assets.yml` runs on every branch except `main`, and only when
`assets.json` or `rust/` changed. It needs the repository secrets
`R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.

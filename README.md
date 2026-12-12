# Burrowlord

A dungeon tower-defense game for the browser. Dig out your dungeon, mine gold, iron and crystal, build and specialise towers along the heroes' road, and keep the Ember Core alive through 25 waves, or carry on into endless waves for a higher score. Every map comes from a seed: share the link and compare scores on the same map.

## Projects

- **`Source/Burrowlord.Client`:** the game, a Vite app in TypeScript with Three.js. The rules live render-free in `src/sim`, so they are covered by Vitest. Its build goes to `Source/Burrowlord.Web/wwwroot`.
- **`Source/Burrowlord.Web`:** an ASP.NET Core app (.NET 10) that serves the built game. It has no server logic yet; it is the place for it later.

## Run locally

While working on the game:

```
cd Source/Burrowlord.Client
npm install
npm run dev
```

To run it through the server, build the game once, then start the server:

```
cd Source/Burrowlord.Client
npm run build
cd ../..
dotnet run --project Source/Burrowlord.Web
```

## Tests

```
cd Source/Burrowlord.Client
npm test
cd ../..
dotnet test
```

`dotnet test` needs the built game.

## Deployment

Every push to `main` builds, tests and uploads the app by FTPS to the IONOS Windows hosting package (the same one as Blattbauer). Pull requests are only built and tested.

- **Out-of-process hosting:** an IONOS package has only one IIS application pool, so every ASP.NET Core app on it must run out-of-process (`AspNetCoreHostingModel` in the project file).
- **FTP access:** the repository secrets `FTP_USERNAME` and `FTP_PASSWORD` belong to an FTP user whose root is the app's own folder on the webspace.
- **Only changed files:** the deploy keeps a list of all published files with their SHA-256 hash in `files.sha256` on the server and uploads only the files whose hash differs from the last deploy. Without the list on the server, everything is uploaded.
- **Zero-touch update:** when server files change, the deploy uploads `app_offline.htm` first, so IIS stops the app and releases its files, and removes it after the upload. Changes to the game alone are uploaded while the app keeps running.
- **HTTPS:** the `.htaccess` in `Source/Burrowlord.Web`, published with the app, makes IONOS redirect `http://` to `https://burrowlord.grox.at`. Adjust the domain there if it changes.

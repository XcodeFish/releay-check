import { clientScript } from "./ui/clientScript.js";
import { appBody } from "./ui/sections.js";
import { appStyles } from "./ui/styles.js";

export function htmlPage(options: { initialHash?: string } = {}): string {
  const initialHashScript = options.initialHash
    ? `<script>window.__RELAY_CHECK_INITIAL_HASH__=${JSON.stringify(options.initialHash)};</script>`
    : "";
  return String.raw`<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>relay-check</title>
    <style>${appStyles()}</style>
  </head>
  <body>
    ${appBody()}
    ${initialHashScript}
    <script type="module">${clientScript()}</script>
  </body>
</html>`;
}

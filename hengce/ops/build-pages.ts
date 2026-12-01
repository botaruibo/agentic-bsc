import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { menus } from "../shared/menu-routes.ts";

const template = await readFile("web/document.html", "utf8");
await mkdir("public/pages", { recursive: true });
await build({
  entryPoints: Object.fromEntries(menus.map(m => [m.entry, `menu:${m.entry}`])),
  outdir: "public/pages", bundle: true, splitting: true, format: "esm",
  minify: true, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "menu-entries",
    setup(build) {
      build.onResolve({ filter: /^menu:/ }, args => ({ path: args.path.slice(5), namespace: "menu" }));
      build.onLoad({ filter: /.*/, namespace: "menu" }, args => {
        const menu = menus.find(m => m.entry === args.path)!;
        return { resolveDir: resolve("web"), contents: `import Page from "./pages/${menu.entry}"; import {mount} from "./decision"; mount(${JSON.stringify(menu.key)},Page);` };
      });
    },
  }],
});
await build({entryPoints:["web/theme/index.css"],outfile:"public/app.css",bundle:true,minify:true});
for (const menu of menus) {
  const html=template.replace("{{title}}",`${menu.label} · 衡策`).replace("{{entry}}",menu.entry);
  await writeFile(menu.path==="/"?"public/index.html":`public/pages/${menu.entry}.html`,html);
}

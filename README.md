# zero-js-wat-web

Compact (< 512 byte) WebAssembly parser module paired with HTML Declarative Shadow DOM (`shadowrootmode="open"`), native `popover`, Invoker Commands (`commandfor`), CSS Anchor Positioning, and mutually exclusive `<details name="...">` inspection panes.

## Local Development & Verification

```bash
npm install
npm run types
npm run check
npm run dev
```

## Deploy & Cloudflare Workers Git Integration

```bash
npx wrangler deploy
```

In the Cloudflare dashboard: connect `PaulKinlan/zero-js-wat-web` (`main`) with deploy command `npx wrangler deploy`.

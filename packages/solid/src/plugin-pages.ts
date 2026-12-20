import type { Plugin } from 'vite';
import { createPagesPlugin, generateComponentManifest } from 'void/pages';
import type { PageScanResult, PagesPluginOptions } from 'void/pages';

export type { PrefetchConfig } from 'void/pages';

const CLIENT_ENTRY_ID = 'virtual:void-pages-client';

export function pagesPlugin(pagesDir: string, options?: PagesPluginOptions): Plugin {
  return createPagesPlugin(pagesDir, {
    name: 'void-solid:pages',
    root: options?.root,
    deployRecovery: options?.deployRecovery,
    prefetchContext: options?.prefetch?.context,
    generateRenderer(scan) {
      return generateRendererModule(scan, pagesDir);
    },
    client: {
      runtime: '@void/solid/pages-client',
      start: 'startSolidPages',
      options,
    },
    async config({ isDev, scan }) {
      if (isDev) {
        return {
          optimizeDeps: {
            // Pre-include Solid entries discovered late via dynamic imports
            include: ['solid-js', '@solidjs/web'],
          },
          environments: {
            void_worker: {
              // The Worker renders with the same entries. Name them so it has them before its
              // first request.
              optimizeDeps: { include: ['solid-js', '@solidjs/web'] },
            },
          },
        };
      }

      // Skip the pages-client bundle when all pages are island pages
      const pageScan = await scan();
      if (
        !pageScan?.pages.some((page) => !page.island) &&
        !pageScan?.boundaries?.some(
          (boundary) => boundary.kind === 'not-found' && !boundary.directory,
        )
      ) {
        return;
      }

      return {
        build: {
          manifest: true,
          rollupOptions: {
            input: { 'pages-client': CLIENT_ENTRY_ID },
          },
        },
      };
    },
  });
}

function generateRendererModule(scan: PageScanResult, pagesDir: string): string {
  return `
import { PagesApp } from "@void/solid/pages-app";
import { renderToStream, generateHydrationScript } from "@solidjs/web";
import { createComponent } from "solid-js";
import { createSsrRouter, idleNavigationState } from "void/pages-client";
import { renderPageDocument } from "void/pages-server";

${generateComponentManifest(scan, pagesDir)}

export async function renderPage(pageObj, assetTags, requestUrl) {
  const PageComponent = (await components[pageObj.component]()).default;
  const layoutIds = layoutTree[pageObj.component] || [];
  const layoutComponents = await Promise.all(
    layoutIds.map(async (id) => (await components[id]()).default)
  );

  const page = { component: PageComponent, id: pageObj.component };
  const hasBoundaries = Object.keys(boundaryManifest.plans).length > 0;
  function ServerApp() {
    return createComponent(PagesApp, {
      shared: pageObj.shared || {},
      errors: pageObj.errors || {},
      router: createSsrRouter(pageObj.url || "/", pageObj.params || {}, requestUrl, pageObj.query),
      params: pageObj.params || {},
      navigation: () => idleNavigationState(),
      page: () => page,
      pageProps: () => pageObj.props,
      layouts: () => layoutComponents,
      // Server boundaries rethrow; the client chooses the _error page to show.
      boundaries: hasBoundaries ? () => [] : null,
      generation: () => 0,
      url: () => pageObj.url || "/",
      onFailure() {},
      server: true,
    });
  }

  // Use createComponent to match the client's hydration tree structure
  const html = await renderToStream(() => createComponent(ServerApp, {}), { nonce: assetTags.nonce, manifest: {} });
  const renderedCss = (await assetTags.renderedCss?.()) ?? "";
  return renderPageDocument({
    page: pageObj,
    assetTags,
    renderedCss,
    headEnd: pageObj.documentOnly ? "" : generateHydrationScript({ nonce: assetTags.nonce }),
    appHtml: html,
  });
}
`;
}

import { hydrate, render } from '@solidjs/web';
import { createComponent, createSignal, createStore, flush } from 'solid-js';
import {
  createLivePageQuery,
  createRouterFacade,
  createVoidRouter,
  idleNavigationState,
  pageBoundarySlots,
  showTerminalPageError,
} from 'void/pages-client';
import type { PagesClientConfig, VoidRouter } from 'void/pages-client';
import { setActionRouter } from './action.ts';
import { PagesApp } from './pages-app.ts';
import type { PageEntry, SolidComponent } from './pages-app.ts';

type DeferredValue = { value: unknown; loading: boolean; error: Error | null };

export type SolidPagesConfig = PagesClientConfig<SolidComponent>;

// Pages and layouts keep the objects returned by useShared() and useParams()
// across navigations, so update them in place.
function replaceInPlace(target: Record<string, unknown>, next: object | null | undefined) {
  const values = next ?? {};
  // Keep unchanged keys so their reactive subscribers stay idle.
  for (const key of Object.keys(target)) {
    if (!Object.hasOwn(values, key)) {
      delete target[key];
    }
  }
  Object.assign(target, values);
}

/** Start the client router and hydrate the Solid app the server rendered. */
export async function startSolidPages(config: SolidPagesConfig): Promise<{ router: VoidRouter }> {
  const dev = !!config.dev;
  // A new page object re-creates the page; props alone update it in place.
  const [page, setPage] = createSignal<PageEntry>({ component: null });
  const [pageProps, setPageProps] = createSignal<Record<string, unknown>>({});
  const [boundaryGeneration, setBoundaryGeneration] = createSignal(0);
  const [layouts, setLayouts] = createSignal<Array<SolidComponent>>([]);
  const [shared, setShared] = createStore<Record<string, unknown>>({});
  const [params, setParams] = createStore<Record<string, string>>({});
  const [pageQuery, setPageQuery] = createSignal<Record<string, unknown>>({});
  const query = createLivePageQuery(pageQuery);
  const [errors, setErrors] = createSignal<Record<string, string>>({});
  const [trackRouteUrl, setRouteUrlSignal] = createSignal('');
  // Not the signal alone: it returns its old value until Solid flushes, and the pages that settle
  // right after syncInitialUrl, inside a flush, read the URL it just set.
  let currentRouteUrl = '';
  const routeUrl = () => {
    trackRouteUrl();
    return currentRouteUrl;
  };
  const setRouteUrl = (url: string) => {
    currentRouteUrl = url;
    setRouteUrlSignal(url);
  };
  // The page prefetch the page on screen was rendered from; its router facade reports it.
  let prefetchSignal: AbortSignal | undefined;
  const [routeParams, setRouteParams] = createSignal<Record<string, string>>({});
  const [navigation, setNavigation] = createSignal(idleNavigationState());

  const {
    router,
    initialPageData,
    initialComponent,
    initialLayouts,
    initialPageKey,
    initialRouteUrl,
    start,
    syncInitialUrl,
    commitInitialRender,
  } = await createVoidRouter<SolidComponent>({
    ...config,
    adapter: {
      createDeferred: (): DeferredValue => ({ value: null, loading: true, error: null }),
      resolveDeferred: (_deferred, value): DeferredValue => ({
        value,
        loading: false,
        error: null,
      }),
      rejectDeferred: (_deferred, error): DeferredValue => ({
        value: null,
        loading: false,
        error: new Error(error),
      }),
      isLoading: (deferred: DeferredValue) => deferred.loading,
      applyUpdate(pageData, component, layoutComponents, options) {
        prefetchSignal = options.prefetchSignal;
        const nextParams = pageData.params ?? {};
        const current = page();
        // A hot update brings a new component under the same key.
        const keep = current.key === options.pageKey && current.component === component;
        setBoundaryGeneration((n) => n + 1);
        setRouteUrl(options.url);
        if (!keep) {
          setPage({ component, id: pageData.component, key: options.pageKey });
        }
        setPageProps(pageData.props);
        setLayouts(layoutComponents);
        setShared((draft) => replaceInPlace(draft, pageData.shared));
        setErrors(pageData.errors ?? {});
        setParams((draft) => replaceInPlace(draft, nextParams));
        setRouteParams(nextParams);
        setPageQuery(pageData.query ?? {});
        // The router restores scroll and focus on the new page right after this returns.
        flush();
      },
      onDeferredUpdate(props) {
        setPageProps({ ...props });
      },
    },
    onRouteChange(url) {
      setRouteUrl(url);
    },
    onNavigationChange(next) {
      setNavigation(next);
    },
  }).catch((error: unknown) => {
    showTerminalPageError(undefined, { error, dev });
    throw error;
  });

  const reactiveRouter = createRouterFacade(
    router,
    () => routeUrl(),
    () => routeParams(),
    () => query,
    () => prefetchSignal,
  );
  setActionRouter(reactiveRouter);

  setPage({ component: initialComponent, id: initialPageData.component, key: initialPageKey });
  setRouteUrl(initialRouteUrl);
  setPageProps(initialPageData.props);
  setLayouts(initialLayouts);
  setShared((draft) => replaceInPlace(draft, initialPageData.shared));
  setErrors(initialPageData.errors ?? {});
  setParams((draft) => replaceInPlace(draft, initialPageData.params));
  setRouteParams(initialPageData.params ?? {});
  setPageQuery(initialPageData.query ?? {});
  // Hydration reads these values, and a signal returns its old value until Solid flushes.
  flush();

  const flushRouter = () => {
    router.flush(routeUrl());
  };

  const appEl = document.getElementById('app');
  if (!appEl) {
    throw new Error('pages: Missing #app element for Void Solid pages hydration.');
  }
  const hydrating = appEl.getAttribute('data-void-ssr') !== 'false';

  const boundaryManifest = config.boundaryManifest;
  const App = () =>
    createComponent(PagesApp, {
      shared,
      errors,
      router: reactiveRouter,
      params,
      navigation,
      page,
      pageProps,
      layouts,
      boundaries:
        boundaryManifest && Object.keys(boundaryManifest.plans).length > 0
          ? (depth: number) =>
              pageBoundarySlots(boundaryManifest, page().id ?? '', config.components).filter(
                (boundary) => boundary.depth === depth,
              )
          : null,
      generation: boundaryGeneration,
      url: routeUrl,
      dev,
      onFailure: flushRouter,
      onMounted: hydrating ? syncInitialUrl : undefined,
    });

  if (hydrating) {
    hydrate(() => createComponent(App, {}), appEl);
  } else {
    render(() => createComponent(App, {}), appEl);
  }
  appEl.setAttribute('data-hydrated', 'true');
  start();
  commitInitialRender();
  return { router: reactiveRouter };
}

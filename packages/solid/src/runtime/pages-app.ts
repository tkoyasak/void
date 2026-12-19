import type { JSX } from '@solidjs/web';
import { createComponent, createMemo, merge, onSettled, untrack } from 'solid-js';
import type { Accessor, Component } from 'solid-js';
import type { ClientPageBoundary, NavigationState, VoidRouter } from 'void/pages-client';
import {
  ErrorsContext,
  NavigationContext,
  ParamsContext,
  RouterContext,
  SharedContext,
} from './context.ts';
import { PageErrorBoundary } from './PageErrorBoundary.ts';

// oxlint-disable-next-line no-explicit-any -- component props are narrowed by generated route types
export type SolidComponent = Component<any>;
export type PageEntry = { component: SolidComponent | null; id?: string; key?: string };

export type PagesAppProps = {
  shared: Record<string, unknown>;
  errors: Record<string, string> | Accessor<Record<string, string>>;
  router: VoidRouter;
  params: Record<string, string>;
  navigation: Accessor<NavigationState>;
  page: Accessor<PageEntry>;
  pageProps: Accessor<Record<string, unknown>>;
  layouts: Accessor<ReadonlyArray<SolidComponent>>;
  /** The `_error` boundaries at one layout depth, or null when the app has none. */
  boundaries: ((depth: number) => Array<ClientPageBoundary>) | null;
  generation: Accessor<number>;
  url: Accessor<string>;
  onFailure: () => void;
  /** Runs once the app has mounted, before the settle callbacks of the pages and layouts in it. */
  onMounted?: (() => void) | undefined;
  server?: boolean | undefined;
  dev?: boolean | undefined;
};

/**
 * The provider, boundary and layout tree of a Pages app. The server renders it and the browser
 * hydrates it, so both create the same owners and therefore the same hydration keys.
 */
export function PagesApp(props: PagesAppProps): JSX.Element {
  function renderSlot(depth: number): JSX.Element {
    const boundaries = props.boundaries;
    if (!boundaries) {
      return renderSlotContent(depth);
    }
    return createComponent(PageErrorBoundary, {
      get boundaries() {
        return boundaries(depth);
      },
      get generation() {
        return props.generation();
      },
      server: props.server,
      dev: props.dev,
      onFailure: props.onFailure,
      get children() {
        return renderSlotContent(depth);
      },
    });
  }

  // Each slot re-renders only when its own layout or page changes, so layouts above it keep
  // their state. The inner slot is created before its layout, in the order the server renders.
  function renderSlotContent(depth: number): JSX.Element {
    const entry = createMemo(() => {
      const list = props.layouts();
      return depth < list.length ? list[depth] : props.page();
    });
    const content = createMemo(() => {
      const current = entry();
      return untrack(() => {
        if (typeof current === 'function') {
          const child = renderSlot(depth + 1);
          return createComponent(current, {
            get children() {
              return child;
            },
          });
        }
        return current.component
          ? createComponent(current.component, merge(props.pageProps))
          : null;
      });
    });
    // Solid inserts a function child reactively, which its JSX type does not describe.
    // oxlint-disable-next-line quality/no-chained-type-assertions -- An accessor is a valid child.
    return content as unknown as JSX.Element;
  }

  onSettled(() => {
    props.onMounted?.();
  });
  return createComponent(SharedContext, {
    get value() {
      return props.shared;
    },
    get children() {
      return createComponent(ErrorsContext, {
        get value() {
          return props.errors;
        },
        get children() {
          return createComponent(RouterContext, {
            get value() {
              return props.router;
            },
            get children() {
              return createComponent(ParamsContext, {
                get value() {
                  return props.params;
                },
                get children() {
                  return createComponent(NavigationContext, {
                    get value() {
                      return props.navigation;
                    },
                    get children() {
                      // Shows the fallback screen when no _error can render, with or without
                      // boundaries.
                      return createComponent(PageErrorBoundary, {
                        terminal: true,
                        get server() {
                          return props.server;
                        },
                        get dev() {
                          return props.dev;
                        },
                        get url() {
                          return props.url();
                        },
                        generation: 0,
                        onFailure: props.onFailure,
                        get children() {
                          return renderSlot(0);
                        },
                      });
                    },
                  });
                },
              });
            },
          });
        },
      });
    },
  });
}

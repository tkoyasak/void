import type { JSX } from '@solidjs/web';
import { createComponent, createEffect, Errored, lazy, Loading } from 'solid-js';
import type { Component } from 'solid-js';
import { reportPageError, showTerminalPageError } from 'void/pages-client';
import type { ClientPageBoundary, ErrorPageProps } from 'void/pages-client';

type Props = {
  boundaries?: Array<ClientPageBoundary> | undefined;
  terminal?: boolean | undefined;
  url?: string | undefined;
  server?: boolean | undefined;
  generation: number;
  onFailure: () => void;
  dev?: boolean | undefined;
  children?: JSX.Element;
};
function noop(): void {}

export function PageErrorBoundary(props: Props): JSX.Element {
  let resetBoundary = noop;
  createEffect(
    () => props.generation,
    () => resetBoundary(),
    { defer: true },
  );
  return createComponent(Errored, {
    fallback(readError, reset) {
      const error = readError();
      if (props.server) {
        throw error;
      }
      if (props.terminal) {
        props.onFailure();
        showTerminalPageError(props.url, { error, dev: props.dev });
        return null;
      }
      const [boundary, ...outer] = props.boundaries ?? [];
      if (!boundary) {
        throw error;
      }
      const Fallback = lazy(boundary.load as () => Promise<{ default: Component<ErrorPageProps> }>);
      const pageError = reportPageError(error, props.dev);
      resetBoundary = reset;
      props.onFailure();
      return createComponent(PageErrorBoundary, {
        boundaries: outer,
        get generation() {
          return props.generation;
        },
        onFailure: props.onFailure,
        dev: props.dev,
        get children() {
          return createComponent(Loading, {
            fallback: null,
            get children() {
              return createComponent(Fallback, { error: pageError });
            },
          });
        },
      });
    },
    get children() {
      return props.children;
    },
  });
}

import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, omit } from 'solid-js';
import {
  formErrorMessage,
  formRetryMessage,
  formSubmissionBlocked,
  scheduleFormRetry,
} from 'void/pages-client';
import type { FormModel, FormMethod, VoidActionError } from 'void/pages-client';

export type FormProps = Omit<
  JSX.FormHTMLAttributes<HTMLFormElement>,
  'action' | 'onSubmit' | 'method' | 'onError'
> & {
  form: FormModel;
  method?: FormMethod | undefined;
  renderError?: ((error: VoidActionError) => JSX.Element) | undefined;
};
export function Form(props: FormProps): JSX.Element {
  const local = props;
  const rest = omit(props, 'form', 'method', 'renderError', 'children');
  const [now, setNow] = createSignal(Date.now());
  createEffect(
    () => local.form.error,
    (error) => scheduleFormRetry(error, () => setNow(Date.now())),
    { ssrSource: 'client' },
  );
  return (
    <form
      {...rest}
      aria-busy={local.form.pending ? 'true' : 'false'}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!formSubmissionBlocked(local.form, now())) {
          await local.form[local.method ?? 'post']();
        }
      }}
    >
      {formErrorMessage(local.form) && (
        <div role="alert" data-void-form-error>
          {local.form.error && local.renderError
            ? local.renderError(local.form.error)
            : formErrorMessage(local.form)}
          {formRetryMessage(local.form.error) && <p>{formRetryMessage(local.form.error)}</p>}
        </div>
      )}
      {local.children}
    </form>
  );
}

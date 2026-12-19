import { createEffect, createMemo, createSignal, createStore, reconcile, untrack } from 'solid-js';
import type { Accessor } from 'solid-js';
import { cloneFormValue, createFormController, formHasChanges } from 'void/pages-client';
import type { FormController, FormSnapshot } from 'void/pages-client';

type FormBinding = {
  controller: FormController;
  data: Record<string, unknown>;
  /** One accessor per snapshot field, so a reader reruns only when its own field changes. */
  state: { readonly [Field in keyof FormSnapshot]: Accessor<FormSnapshot[Field]> };
  hasChanges: Accessor<boolean>;
  setData: (field: string, value: unknown) => void;
};

/**
 * Keep a form's data in a store and render its controller's snapshot. Page-level errors are a
 * signal accessor in the browser and a plain object on the server.
 */
export function useFormController(
  defaults: Record<string, unknown>,
  pageErrors?: Record<string, string> | Accessor<Record<string, string>> | null,
): FormBinding {
  const readPageErrors = typeof pageErrors === 'function' ? pageErrors : () => pageErrors ?? null;
  const [data, setDataStore] = createStore(cloneFormValue(defaults));
  // The controller reads the data right after writing it, but a store read returns the old
  // value until Solid flushes. It reads this copy, which every write updates at once.
  const written = cloneFormValue(defaults);
  function writeField(field: string, value: unknown) {
    written[field] = value;
    setDataStore((draft) => {
      draft[field] = value;
    });
  }
  const controller = createFormController({
    defaults,
    // Untracked: later errors reach the controller through the effect below. A tracked read
    // would rebuild the form in whichever computation called useForm.
    pageErrors: untrack(readPageErrors),
    data: {
      read: () => written,
      write(values, replace) {
        if (replace) {
          for (const field of Object.keys(written)) {
            delete written[field];
          }
          Object.assign(written, values);
          setDataStore(reconcile(cloneFormValue(values)));
          return;
        }
        for (const [field, value] of Object.entries(values)) {
          writeField(field, value);
        }
      },
    },
  });
  // One signal per field: a setter skips an unchanged value, so a reader reruns only when its own
  // field changes. Memos would do the same in the browser, but Solid's server build computes a
  // memo once.
  const initial = controller.getSnapshot();
  const [errors, setErrors] = createSignal(initial.errors);
  const [error, setError] = createSignal(initial.error);
  const [pending, setPending] = createSignal(initial.pending);
  const [wasSuccessful, setWasSuccessful] = createSignal(initial.wasSuccessful);
  const [recentlySuccessful, setRecentlySuccessful] = createSignal(initial.recentlySuccessful);
  const [result, setResult] = createSignal(initial.result);
  const [formDefaults, setFormDefaults] = createSignal(initial.defaults);
  controller.subscribe(() => {
    const next = controller.getSnapshot();
    setErrors(next.errors);
    setError(() => next.error);
    setPending(next.pending);
    setWasSuccessful(next.wasSuccessful);
    setRecentlySuccessful(next.recentlySuccessful);
    setResult(() => next.result);
    setFormDefaults(next.defaults);
  });
  const state = {
    errors,
    error,
    pending,
    wasSuccessful,
    recentlySuccessful,
    result,
    defaults: formDefaults,
  };
  // Created even for errors that never change, as on the server: each effect takes a hydration
  // key, so skipping it on one side shifts the keys of everything rendered after it.
  createEffect(readPageErrors, (errors) => controller.syncPageErrors(errors), { defer: true });

  const hasChanges = () => formHasChanges(data, formDefaults());
  return {
    controller,
    data,
    state,
    hasChanges: createMemo(hasChanges),
    setData(field, value) {
      writeField(field, value);
      // Effects run at the next flush, after this, so a validator's error for the new value
      // outlives the edit.
      controller.dataChanged();
    },
  };
}

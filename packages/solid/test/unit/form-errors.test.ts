import { children, createComponent, createEffect, createRoot, createSignal, flush } from 'solid-js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ErrorsContext } from '../../src/runtime/context.ts';
import { useForm as typedUseForm } from '../../src/runtime/use-form.ts';

// Client memos must react to edits; Solid's server runtime evaluates them only once. The
// package exports only pick a build by condition, so load the browser builds by file.
vi.mock('solid-js', async () => {
  const { createRequire } = await import('node:module');
  return import(
    createRequire(import.meta.url)
      .resolve('solid-js/package.json')
      .replace(/package\.json$/, 'dist/solid.js')
  ) as Promise<typeof import('solid-js')>;
});

type TestForm = {
  data: Readonly<Record<string, unknown>>;
  errors: Record<string, string>;
  setData(field: string, value: unknown): void;
  setError(field: string, message: string): void;
  clearErrors(...fields: Array<string>): void;
};
const useForm = typedUseForm as unknown as (
  url: string,
  defaults: Record<string, unknown>,
) => TestForm;

function createForm(
  server: Record<string, string> = { email: 'Invalid email', name: 'Required' },
  defaults: Record<string, unknown> = { email: '', name: '' },
) {
  const [serverErrors, setServerErrors] = createSignal(server);
  let form!: TestForm;
  const dispose = createRoot((dispose) => {
    // Observe the children the way a render does, so the provider runs them and effects fire.
    createEffect(
      children(() =>
        createComponent(ErrorsContext, {
          value: serverErrors,
          get children() {
            form = useForm('/test', defaults);
            return null;
          },
        }),
      ),
      () => {},
    );
    return dispose;
  });
  return { form, setServerErrors, dispose };
}

describe('useForm router errors', () => {
  it('keeps unrelated server errors when adding client errors', () => {
    const { form, dispose } = createForm();
    try {
      form.setError('name', 'Client error');
      flush();
      expect(form.errors).toEqual({ email: 'Invalid email', name: 'Client error' });
    } finally {
      dispose();
    }
  });

  it('clears server errors without reviving them after local edits', () => {
    const { form, dispose } = createForm();
    try {
      form.setData('email', 'valid@example.com');
      flush();
      expect(form.errors).toEqual({ name: 'Required' });
      form.setError('email', 'Client error');
      form.clearErrors('name');
      form.setData('email', 'other@example.com');
      flush();
      expect(form.errors).toEqual({});
      form.clearErrors();
      flush();
      expect(form.errors).toEqual({});
    } finally {
      dispose();
    }
  });

  it('clears only the errors of the fields a change touched', () => {
    const { form, dispose } = createForm(
      {
        'profile.name': 'Required name',
        'profile.email': 'Required email',
        'contacts.0.email': 'First email',
        'contacts.1.email': 'Second email',
        name: 'Unrelated',
      },
      {
        profile: { name: '', email: '' },
        contacts: [{ email: '' }, { email: '' }],
      },
    );
    try {
      form.setData('profile', { name: 'Alex', email: '' });
      flush();
      expect(form.errors).toEqual({
        'profile.email': 'Required email',
        'contacts.0.email': 'First email',
        'contacts.1.email': 'Second email',
        name: 'Unrelated',
      });

      form.setData('contacts', [{ email: '' }, { email: 'alex@example.com' }]);
      flush();
      expect(form.errors).toEqual({
        'profile.email': 'Required email',
        'contacts.0.email': 'First email',
        name: 'Unrelated',
      });

      form.clearErrors('profile');
      flush();
      expect(form.errors).toEqual({ 'contacts.0.email': 'First email', name: 'Unrelated' });

      form.setError('profile.name', 'Required name');
      flush();
      expect(form.errors).toEqual({
        'profile.name': 'Required name',
        'contacts.0.email': 'First email',
        name: 'Unrelated',
      });

      form.clearErrors('contacts');
      flush();
      expect(form.errors).toEqual({ 'profile.name': 'Required name', name: 'Unrelated' });

      form.clearErrors();
      flush();
      expect(form.errors).toEqual({});
    } finally {
      dispose();
    }
  });

  it('shows new server results after earlier errors were cleared', () => {
    const { form, setServerErrors, dispose } = createForm();
    try {
      form.clearErrors();
      flush();
      expect(form.errors).toEqual({});
      setServerErrors({ email: 'New email error', name: 'New name error' });
      flush();
      expect(form.errors).toEqual({ email: 'New email error', name: 'New name error' });
    } finally {
      dispose();
    }
  });
});

it('keeps an untouched row error when clearing its parent array error', () => {
  const { form, dispose } = createForm(
    {
      contacts: 'At least one valid email required',
      'contacts.0.email': 'First email required',
      'contacts.1.email': 'Second email required',
    },
    { contacts: [{ email: '' }, { email: '' }] },
  );
  try {
    form.setData('contacts', [{ email: 'fixed@example.com' }, { email: '' }]);
    flush();
    expect(form.errors).toEqual({ 'contacts.1.email': 'Second email required' });
  } finally {
    dispose();
  }
});

it('clears an array count error after adding an undefined entry', () => {
  const { form, dispose } = createForm({ contacts: 'Add a second row' }, { contacts: [undefined] });
  try {
    form.setData('contacts', [undefined, undefined]);
    flush();
    expect(form.data.contacts).toEqual([undefined, undefined]);
    expect(form.errors).toEqual({});
  } finally {
    dispose();
  }
});

it('clears a nested error when the new object drops its key', () => {
  const { form, dispose } = createForm(
    { 'profile.nickname': 'Nickname unavailable' },
    { profile: { name: '', nickname: 'Reserved name' } },
  );
  try {
    form.setData('profile', { name: 'Alex' });
    flush();
    expect(form.data.profile).toEqual({ name: 'Alex' });
    expect(form.errors).toEqual({});
  } finally {
    dispose();
  }
});

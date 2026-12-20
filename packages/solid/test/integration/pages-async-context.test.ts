import { definePagesAsyncContextContract } from '../../../../test/pages-async-context-contract.ts';

definePagesAsyncContextContract({
  playground: 'playground/solid-pages',
  plugin: { name: 'voidSolid', module: '@void/solid/plugin' },
  pages: {
    'pages/locale.tsx': `import { scope } from '../src/locale.ts';
import type { Props } from './locale.server.ts';

export default function LocalePage(props: Props) {
  return (
    <main>
      <p>{props.loaded}</p>
      <p>{'shell=' + scope()}</p>
      {props.later.loading ? <p>waiting</p> : <p>{props.later.value}</p>}
    </main>
  );
}
`,
    // renderToStream waits for the async memo, then renders the boundary's content.
    'pages/suspended.tsx': `import { createMemo, Loading } from 'solid-js';
import { scope, tick } from '../src/locale.ts';

function Suspended() {
  const ready = createMemo(async () => {
    await tick(50);
    return true;
  });
  return <p>{ready() ? 'suspended=' + scope() : 'pending'}</p>;
}

export default function SuspendedPage() {
  return (
    <main>
      <p>{'shell=' + scope()}</p>
      <Loading fallback={<p>waiting</p>}>
        <Suspended />
      </Loading>
    </main>
  );
}
`,
  },
  suspended: { streamed: false },
});

// Stories for TestTable: a run with mixed results, and one where every test passed.
import { TESTS } from '../stories/sample';
import { TestTable } from './TestTable';

export const MixedRun = () => <TestTable tests={TESTS} />;
export const AllPassed = () => <TestTable tests={TESTS.filter((t) => t.status === 'passed')} />;

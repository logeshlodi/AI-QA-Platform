import { readdirSync } from 'node:fs';
import path from 'node:path';
import { formatCanIDeploy, PactBroker } from './broker';
import { gitBranch, gitVersion } from './git';

/**
 * pnpm contract:broker <command>, against PACT_BROKER_URL (default http://localhost:9292):
 *
 *   publish                              every pact in pacts/, as this commit on this branch
 *   can-i-deploy <pacticipant> [--to e]  exits 1 when the broker says no (environment: test)
 *   record-deployment <pacticipant> [--to e]
 *
 * The version is the git commit (GIT_COMMIT, or `git rev-parse HEAD`) and the branch GIT_BRANCH or
 * the current branch, so the consumer, the provider and the gate all name the same build.
 */

const BROKER = process.env.PACT_BROKER_URL ?? 'http://localhost:9292';
const PACTS = path.resolve(__dirname, '..', 'pacts');

async function main(argv: string[]): Promise<number> {
  const [command, pacticipant] = argv;
  const at = argv.indexOf('--to');
  const environment = at >= 0 ? argv[at + 1]! : 'test';
  const broker = new PactBroker(BROKER);
  if (!(await broker.isUp())) {
    console.error(`No Pact Broker at ${BROKER}: start it with COMPOSE_PROFILES=contracts pnpm stack:up`);
    return 1;
  }
  const version = gitVersion();
  switch (command) {
    case 'publish': {
      // Pact names its files <consumer>-<provider>.json.
      const pacts = readdirSync(PACTS)
        .filter((f) => f.endsWith('.json'))
        .map((file) => {
          const [consumer, ...provider] = path.basename(file, '.json').split('-');
          return { consumer: consumer!, provider: provider.join('-'), file: path.join(PACTS, file) };
        });
      await broker.publish(version, gitBranch(), pacts);
      console.log(`published ${pacts.map((p) => p.consumer).join(', ')} at ${version} (${gitBranch()})`);
      return 0;
    }
    case 'can-i-deploy': {
      if (!pacticipant) throw new Error('Name the service: can-i-deploy <pacticipant> [--to <environment>]');
      const answer = await broker.canIDeploy(pacticipant, version, environment);
      console.log(formatCanIDeploy(pacticipant, version, environment, answer));
      return answer.summary.deployable ? 0 : 1;
    }
    case 'record-deployment': {
      if (!pacticipant)
        throw new Error('Name the service: record-deployment <pacticipant> [--to <environment>]');
      await broker.recordDeployment(pacticipant, version, environment);
      console.log(`recorded ${pacticipant} ${version} as deployed to ${environment}`);
      return 0;
    }
    default:
      console.error(
        'Use: publish | can-i-deploy <pacticipant> [--to env] | record-deployment <pacticipant> [--to env]',
      );
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: Error) => {
    console.error(error.message);
    process.exit(1);
  },
);

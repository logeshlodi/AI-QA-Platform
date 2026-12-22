// Generated from: styles/login/bdd/login.feature
import { test } from "playwright-bdd";

test.describe('Login, BDD', () => {

  test('A standard user signs in and sees the products', { tag: ['@lab', '@team-storefront'] }, async ({ Given, When, Then, page }) => { 
    await Given('I am on the login page', null, { page }); 
    await When('I sign in as "standard_user"', null, { page }); 
    await Then('I see the page "Products"', null, { page }); 
  });

  test('A locked-out user is told why', { tag: ['@lab', '@team-storefront'] }, async ({ Given, When, Then, page }) => { 
    await Given('I am on the login page', null, { page }); 
    await When('I sign in as "locked_out_user"', null, { page }); 
    await Then('I am told "Sorry, this user has been locked out."', null, { page }); 
  });

});

// == technical section ==

test.use({
  $test: [({}, use) => use(test), { scope: 'test', box: true }],
  $uri: [({}, use) => use('styles/login/bdd/login.feature'), { scope: 'test', box: true }],
  $bddFileData: [({}, use) => use(bddFileData), { scope: "test", box: true }],
});

const bddFileData = [ // bdd-data-start
  {"pwTestLine":6,"pickleLine":7,"tags":["@lab","@team-storefront"],"steps":[{"pwStepLine":7,"gherkinStepLine":8,"keywordType":"Context","textWithKeyword":"Given I am on the login page","stepMatchArguments":[]},{"pwStepLine":8,"gherkinStepLine":9,"keywordType":"Action","textWithKeyword":"When I sign in as \"standard_user\"","stepMatchArguments":[{"group":{"start":13,"value":"\"standard_user\"","children":[{"start":14,"value":"standard_user","children":[{}]},{"children":[{}]}]},"parameterTypeName":"string"}]},{"pwStepLine":9,"gherkinStepLine":10,"keywordType":"Outcome","textWithKeyword":"Then I see the page \"Products\"","stepMatchArguments":[{"group":{"start":15,"value":"\"Products\"","children":[{"start":16,"value":"Products","children":[{}]},{"children":[{}]}]},"parameterTypeName":"string"}]}]},
  {"pwTestLine":12,"pickleLine":12,"tags":["@lab","@team-storefront"],"steps":[{"pwStepLine":13,"gherkinStepLine":13,"keywordType":"Context","textWithKeyword":"Given I am on the login page","stepMatchArguments":[]},{"pwStepLine":14,"gherkinStepLine":14,"keywordType":"Action","textWithKeyword":"When I sign in as \"locked_out_user\"","stepMatchArguments":[{"group":{"start":13,"value":"\"locked_out_user\"","children":[{"start":14,"value":"locked_out_user","children":[{}]},{"children":[{}]}]},"parameterTypeName":"string"}]},{"pwStepLine":15,"gherkinStepLine":15,"keywordType":"Outcome","textWithKeyword":"Then I am told \"Sorry, this user has been locked out.\"","stepMatchArguments":[{"group":{"start":10,"value":"\"Sorry, this user has been locked out.\"","children":[{"start":11,"value":"Sorry, this user has been locked out.","children":[{}]},{"children":[{}]}]},"parameterTypeName":"string"}]}]},
]; // bdd-data-end

// Source hash: 94ae8310
// A page object in the extension tests' sample workspace, whose locator the stand-in server's heal
// patches.
export class LoginPage {
  constructor(private readonly page: Page) {}
  readonly submit = this.page.locator('#login-button');
}

// Line 3 above is the one the stand-in MCP server's heal patches: keep it there.
type Page = { locator(selector: string): unknown };

// The sample workspace's page object: the stand-in MCP server's heal patches its locator.
export class LoginPage {
  constructor(private readonly page: Page) {}
  readonly submit = this.page.locator('#login-button');
}

// Line 4 above is the one the stand-in MCP server's heal patches: keep it there.
type Page = { locator(selector: string): unknown };

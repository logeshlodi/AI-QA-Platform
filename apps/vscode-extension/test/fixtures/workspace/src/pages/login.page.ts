export class LoginPage {
  constructor(
    private readonly page: { locator(s: string): unknown; getByRole(r: string, o: object): unknown },
  ) {}
  readonly submit = this.page.locator('#login-button');
}

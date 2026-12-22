// The page shown for an address with no page or run behind it.
export default function NotFound() {
  return (
    <main id="main" className="aiqa-main aiqa-narrow">
      <h1>Not found</h1>
      <p>There is no page or run here. It may be older than the history kept.</p>
      <p>
        <a href="/runs">All runs</a>
      </p>
    </main>
  );
}

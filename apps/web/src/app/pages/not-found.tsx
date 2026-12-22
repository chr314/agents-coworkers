import { Beside } from '../components/stand';

export default function NotFound() {
  return (
    <Beside pose="search">
      <h1>Nothing here</h1>
      <p>This address does not lead anywhere. Maybe the office moved, or the link lost a letter on the way.</p>
      <p>
        <a href="/">Go home</a>
      </p>
    </Beside>
  );
}

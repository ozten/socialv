import Link from "next/link";

export default function Home() {
  return (
    <main className="home">
      <h1>VibeDirector</h1>
      <p>Social media videos for small businesses. You run the shop; we make the videos.</p>
      <Link className="button" href="/videos">
        Your videos
      </Link>
    </main>
  );
}

import { Link, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <div className="landing">
      <div className="landing-headline">
        <h1 aria-label="Plan meetings">
          <span>Plan</span>
          <span>meetings</span>
        </h1>
      </div>
      <h1 className="text-3xl font-bold sm:text-4xl lg:hidden">Availability Planner</h1>
      <p className="mt-4 text-lg">Find a time that works for everyone.</p>
      <Link to="/meeting" className="mt-6 inline-block rounded-lg bg-accent px-4 py-3 font-semibold text-on-accent">
        Create a meeting
      </Link>
      <Link to="/availability" className="ml-4 inline-block text-accent underline">
        Try the availability editor
      </Link>
    </div>
  )
}

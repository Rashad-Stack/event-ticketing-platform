
import { createBrowserRouter } from "react-router";

import AppShell from "./app-shell";
import Checkout from "./routes/checkout";
import EventDetails from "./routes/event-details";
import Home from "./routes/home";
import Login from "./routes/login";
import MyBookings from "./routes/my-bookings";
import OrganizerDashboard from "./routes/organizer-dashboard";
import Register from "./routes/register";

function NotFound() {
  return (
    <main className="container mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold">404</h1>
      <p className="text-muted-foreground">
        The requested page could not be found.
      </p>
    </main>
  );
}

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <Home /> },
      { path: "login", element: <Login /> },
      { path: "register", element: <Register /> },
      { path: "events/:eventId", element: <EventDetails /> },
      { path: "checkout/:eventId", element: <Checkout /> },
      { path: "my-bookings", element: <MyBookings /> },
      { path: "organizer/dashboard", element: <OrganizerDashboard /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

import { LogOut, Ticket } from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router";
import { toast } from "sonner";

import { useAuth } from "@/contexts/auth-context";
import { ModeToggle } from "./mode-toggle";
import { Button } from "./ui/button";

export default function Header() {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    toast.success("You have been signed out.");
    navigate("/");
  }

  return (
    <header className="border-b">
      <div className="container mx-auto flex min-h-14 max-w-7xl items-center justify-between gap-4 px-4">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <Ticket className="size-5" />
          <span>Evently</span>
        </Link>

        <nav className="flex items-center gap-3 text-sm">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              isActive
                ? "font-semibold text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }
          >
            Events
          </NavLink>

          {isAuthenticated ? (
            <>
              <span className="hidden text-muted-foreground sm:inline">
                {user?.name}
              </span>

              {user?.role === "CUSTOMER" && (
                <NavLink
                  to="/my-bookings"
                  className={({ isActive }) =>
                    isActive
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }
                >
                  My bookings
                </NavLink>
              )}

              {user?.role === "ORGANIZER" && (
                <NavLink
                  to="/organizer/dashboard"
                  className={({ isActive }) =>
                    isActive
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }
                >
                  Dashboard
                </NavLink>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={handleLogout}
              >
                <LogOut />
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="text-muted-foreground hover:text-foreground"
              >
                Sign in
              </Link>

              <Button size="sm" onClick={() => navigate("/register")}>
                Register
              </Button>
            </>
          )}

          <ModeToggle />
        </nav>
      </div>
    </header>
  );
}
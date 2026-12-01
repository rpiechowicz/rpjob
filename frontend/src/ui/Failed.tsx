import { Component, type ReactNode } from "react";

import { Unreachable } from "@/ui/Unreachable";

/**
 * A view that could not be drawn, or whose code could not be fetched (after a new version went out, a page opened
 * before it asks for files that are gone): instead of an empty page, the screen that offers to try again. Trying
 * again reads the app anew, the new version with it. (A class: React has no other way to catch a render's error.)
 */
export class Failed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error("rpjob: a view failed", error);
  }

  render(): ReactNode {
    return this.state.failed ? <Unreachable onRetry={() => window.location.reload()} /> : this.props.children;
  }
}

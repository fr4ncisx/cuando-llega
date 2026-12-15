import type { ReactNode } from "react";
import { ArrivalsBoard } from "@/presentation/components/ArrivalsBoard";

export default function PassengerLayout({ children }: { children: ReactNode }) {
  return <ArrivalsBoard initialOrigin="santa_fe">{children}</ArrivalsBoard>;
}

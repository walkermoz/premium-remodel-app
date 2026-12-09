import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import CalendarPanel from "../../components/calendar-panel";
import { demoWorkspace } from "../../lib/demo";
import {
  importedCalendarEntries,
  importedGoogleEvent,
} from "../../lib/google-calendar-import";

const event = importedGoogleEvent(
  {
    id: "phone-call",
    summary: "Phone call",
    start: { dateTime: "2026-12-10T15:00:00Z" },
    end: { dateTime: "2026-12-10T15:15:00Z" },
  },
  "personal",
)!;
process.stdout.write(
  renderToStaticMarkup(
    createElement(CalendarPanel, {
      workspace: demoWorkspace(),
      entries: importedCalendarEntries([event]),
      selectedDay: "2026-12-10",
      onSelectDay: () => {},
      onEditTask: () => {},
      onEditProject: () => {},
      onToggleTask: () => {},
    }),
  ),
);

/**
 * /(customer)/assistant — native AI assistant route.
 *
 * Thin route wrapper: all behavior lives in the feature screen so the route
 * file stays identical in shape to the app's other Expo Router entries.
 */

import { AssistantChatScreen } from "@/features/assistant/AssistantChatScreen";

export default function AssistantRoute() {
  return <AssistantChatScreen />;
}

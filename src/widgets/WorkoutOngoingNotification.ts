import type { WorkoutLiveActivityProps } from '@/domain/widgets/widgetSnapshots';

const WorkoutOngoingNotificationStub = {
  async post(
    _props: WorkoutLiveActivityProps,
    _options?: {
      id?: string;
      ongoing?: boolean;
      alertOnlyOnce?: boolean;
      url?: string;
      title?: string;
      text?: string;
      color?: string;
    },
  ): Promise<null> {
    return null;
  },
  async cancelAll(): Promise<void> {
    // No-op on non-Android platforms.
  },
};

export default WorkoutOngoingNotificationStub;

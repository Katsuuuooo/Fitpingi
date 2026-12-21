import type { WorkoutLiveActivityProps } from '@/domain/widgets/widgetSnapshots';

export interface WorkoutLiveActivityHandle {
  update(props: WorkoutLiveActivityProps): Promise<void>;
  end(dismissalPolicy?: 'default' | 'immediate'): Promise<void>;
}

const WorkoutLiveActivityStub = {
  start(
    _props: WorkoutLiveActivityProps,
    _url?: string,
  ): WorkoutLiveActivityHandle | null {
    return null;
  },
  getInstances(): WorkoutLiveActivityHandle[] {
    return [];
  },
};

export default WorkoutLiveActivityStub;

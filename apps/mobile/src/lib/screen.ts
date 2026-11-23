import { useWindowDimensions } from 'react-native';

/**
 * A short screen: iPhone SE-sized (667pt), and how iPhone apps run on iPad (375×667, scaled up).
 * Screens drop decorative height there so the controls keep room.
 */
export function useCompact() {
  return useWindowDimensions().height < 740;
}

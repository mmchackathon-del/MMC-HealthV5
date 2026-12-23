import type { NodeHttpRequest, NodeHttpResponse } from '../../server/httpUtils.ts';
import { handleNearbyHospitalsRequest } from '../../server/overpassProxyService.ts';

export default async function handler(req: NodeHttpRequest, res: NodeHttpResponse): Promise<void> {
  await handleNearbyHospitalsRequest(req, res);
}

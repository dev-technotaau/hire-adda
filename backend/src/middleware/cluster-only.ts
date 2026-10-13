import type { Request, Response, NextFunction } from 'express';
import { BlockList, isIP } from 'node:net';

// Pod, service and loopback ranges. The proxies in front of the app are in
// these ranges too, but trust proxy (app.ts) skips them, so anything that came
// through the ingress or the website's BFF has the visitor's public address in
// req.ip.
const clusterNetworks = new BlockList();
clusterNetworks.addSubnet('10.0.0.0', 8);
clusterNetworks.addSubnet('172.16.0.0', 12);
clusterNetworks.addSubnet('192.168.0.0', 16);
clusterNetworks.addSubnet('127.0.0.0', 8);
clusterNetworks.addSubnet('fc00::', 7, 'ipv6');
clusterNetworks.addAddress('::1', 'ipv6');

export function fromCluster(ip: string | undefined): boolean {
  if (!ip) return false;
  const version = isIP(ip);
  return version !== 0 && clusterNetworks.check(ip, version === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Router guard for endpoints only the cluster calls (Prometheus, Alertmanager).
 * Anyone else skips the router and gets what the path would get if it didn't
 * exist: the app's 404, or the CSRF check for an /api/v1 POST.
 */
export const clusterOnly = () => {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (fromCluster(req.ip)) next();
    else next('router');
  };
};

export default clusterOnly;

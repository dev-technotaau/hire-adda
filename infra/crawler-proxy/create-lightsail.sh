# ============================================================
# Creates the crawler's server on Amazon Lightsail, Mumbai: the $12-a-month
# plan (2 GB, 1.5 TB of traffic), Ubuntu 24.04, IPv4 only, with a fixed address
# (docs/external-jobs-porting/PLAN.md section 5).
#
# Run it in the AWS account that is for the crawler alone: pasted into CloudShell
# (the terminal icon in the AWS console), or from a PC with AWS's command-line
# tool (README.md, step 1). From the start only our VPS and AWS's own console can
# reach the server. Then README.md, step 2.
#
#   PRICE=7   the smaller plan (1 GB, 1 TB), when AWS refuses a new account the
#             $12 one, as it did ours on 27 Dec 2026
# ============================================================
# Every name in a Region must be different, so the address has one of its own
R=ap-south-1; N=hireadda-crawler; IP=$N-ip; VPS=145.223.19.154/32; PRICE=${PRICE:-12}
KEY='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKnt4xiN90/2RhGcDWWtq1ubwqqbOuvPOUtY14IPAMn/ hireadda-crawler'
# On Windows: no /home/… turned into C:/…, and no carriage returns in the answers
L() ( set -o pipefail; MSYS_NO_PATHCONV=1 aws lightsail "$@" --region $R --output text | tr -d '\r' )
PLAN=$(L get-bundles --query "bundles[?price==\`$PRICE.0\` && publicIpv4AddressCount==\`1\` && isActive && contains(supportedPlatforms,'LINUX_UNIX')].[bundleId,price,ramSizeInGb,transferPerMonthInGb] | [0]")
echo "Plan (id, dollars a month, GB of memory, GB of traffic): $PLAN"
L create-instances --instance-names $N --availability-zone ${R}a --blueprint-id ubuntu_24_04 --bundle-id "$(echo "$PLAN" | cut -f1)" --ip-address-type ipv4 --user-data "mkdir -p /home/ubuntu/.ssh; echo '$KEY' >> /home/ubuntu/.ssh/authorized_keys; chown -R ubuntu:ubuntu /home/ubuntu/.ssh; chmod 700 /home/ubuntu/.ssh; chmod 600 /home/ubuntu/.ssh/authorized_keys" --query 'operations[0].status' && {
L allocate-static-ip --static-ip-name $IP --query 'operations[0].status'
until [ "$(L get-instance-state --instance-name $N --query state.name)" = running ]; do echo "starting..."; sleep 5; done
L attach-static-ip --static-ip-name $IP --instance-name $N --query 'operations[0].status'
L put-instance-public-ports --instance-name $N --query 'operation.status' --port-infos "[{\"fromPort\":22,\"toPort\":22,\"protocol\":\"tcp\",\"cidrs\":[\"$VPS\"],\"cidrListAliases\":[\"lightsail-connect\"]},{\"fromPort\":3129,\"toPort\":3129,\"protocol\":\"tcp\",\"cidrs\":[\"$VPS\"]}]"
echo "The crawler's address: $(L get-static-ip --static-ip-name $IP --query staticIp.ipAddress)"
} || echo "Not finished: send the lines above."

# Once setup.sh has run there (README.md, step 6): switch the metadata service off.
# aws lightsail update-instance-metadata-options --region ap-south-1 --instance-name hireadda-crawler --http-endpoint disabled

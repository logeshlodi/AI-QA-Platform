#!/bin/sh
# The stack's dev-only client-certificate PKI for mTLS (the token matrix's mTLS row). Made when the
# stack starts, by the mtls-certs service in stack.compose.yml, into infrastructure/docker/mtls/out
# (git-ignored): no private key is ever committed. Every certificate lasts 30 days; delete out/ to
# make new ones.
#
#   ca.pem                        the partner CA the TLS edge trusts for client certificates
#   partner-a.pem, -key.pem       a client certificate the order service accepts (allow-listed)
#   partner-b.pem, -key.pem       signed by the same CA, but not on the order service's list
#   stranger.pem, -key.pem        self-signed: the edge refuses it during the handshake
set -eu
cd /out
# It stays up after its work, as a stopped container would end `pnpm stack:test`, which runs the
# stack with --abort-on-container-exit. The health check (certificates present) is what the edge
# waits for; SIGTERM ends it at once when the stack stops.
stay_up() {
  trap 'exit 0' TERM INT
  while :; do sleep 3600 & wait $!; done
}
if [ -f ca.pem ] && [ -f partner-a.pem ] && openssl x509 -checkend 86400 -noout -in ca.pem >/dev/null 2>&1; then
  echo "mtls: certificates in place"
  stay_up
fi
rm -f ./*.pem ./*.csr ./*.srl ./*.ext
ec() { openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$1"; }

ec ca-key.pem
openssl req -x509 -new -key ca-key.pem -days 30 -subj "/CN=AIQA dev-only partner CA" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" -out ca.pem

printf 'basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\n' > client.ext
for name in partner-a partner-b; do
  ec "$name-key.pem"
  openssl req -new -key "$name-key.pem" -subj "/O=AIQA partners/CN=$name" -out "$name.csr"
  openssl x509 -req -in "$name.csr" -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 30 \
    -extfile client.ext -out "$name.pem"
done

ec stranger-key.pem
openssl req -x509 -new -key stranger-key.pem -days 30 -subj "/O=Nobody/CN=stranger" \
  -addext "extendedKeyUsage=clientAuth" -out stranger.pem

rm -f ./*.csr ./*.srl client.ext
# Readable by the test run on the host and in the data-tests container: these are dev-only keys.
chmod 644 ./*.pem
echo "mtls: certificates made"
stay_up

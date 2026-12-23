#!/bin/sh
# Creates what the site needs in AWS: a private bucket, and a role that only the
# production deployment of the Vercel project can take, which can read the bucket and
# write only under _decisions/.
# Run once. A step whose result already exists stops the script.
set -eu
BUCKET="${VIBE_BUCKET:-vibedirector-media}"
REGION="${VIBE_REGION:-us-west-2}"
TEAM="${VERCEL_TEAM:-oztens-projects}"
PROJECT="${VERCEL_PROJECT:-vibedirector}"
ROLE=vibedirector-web
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"

aws s3api create-bucket --bucket "$BUCKET" --region "$REGION" --create-bucket-configuration "LocationConstraint=$REGION"
aws s3api put-public-access-block --bucket "$BUCKET" --region "$REGION" --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
# An upload that was cut off is billed until it is cleared away.
aws s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --region "$REGION" --lifecycle-configuration \
  '{"Rules":[{"ID":"clear-unfinished-uploads","Status":"Enabled","Filter":{},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":3}}]}'

# Older versions of the aws program insist on the fingerprint of the last certificate in the chain.
THUMBPRINT="$(openssl s_client -servername oidc.vercel.com -showcerts -connect oidc.vercel.com:443 </dev/null 2>/dev/null |
  awk '/BEGIN CERT/{c=""} {c=c $0 "\n"} /END CERT/{last=c} END{printf "%s", last}' |
  openssl x509 -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')"
aws iam create-open-id-connect-provider --url "https://oidc.vercel.com/$TEAM" --client-id-list "https://vercel.com/$TEAM" --thumbprint-list "$THUMBPRINT"
aws iam create-role --role-name "$ROLE" --assume-role-policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Effect\": \"Allow\",
    \"Principal\": {\"Federated\": \"arn:aws:iam::$ACCOUNT:oidc-provider/oidc.vercel.com/$TEAM\"},
    \"Action\": \"sts:AssumeRoleWithWebIdentity\",
    \"Condition\": {\"StringEquals\": {
      \"oidc.vercel.com/$TEAM:aud\": \"https://vercel.com/$TEAM\",
      \"oidc.vercel.com/$TEAM:sub\": \"owner:$TEAM:project:$PROJECT:environment:production\"
    }}
  }]
}" --query Role.Arn --output text
aws iam put-role-policy --role-name "$ROLE" --policy-name read-media --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [
    {\"Effect\": \"Allow\", \"Action\": \"s3:ListBucket\", \"Resource\": \"arn:aws:s3:::$BUCKET\"},
    {\"Effect\": \"Allow\", \"Action\": \"s3:GetObject\", \"Resource\": \"arn:aws:s3:::$BUCKET/*\"},
    {\"Effect\": \"Allow\", \"Action\": \"s3:PutObject\", \"Resource\": \"arn:aws:s3:::$BUCKET/_decisions/*\"}
  ]
}"

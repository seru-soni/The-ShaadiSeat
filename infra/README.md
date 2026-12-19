# ShaadiSeat — Minimal AWS Deployment Runbook

Provisions: **Cognito** + **DynamoDB** (`shaadiseat-app` + 3 GSIs) + **ECR** + **ECS Fargate** (FastAPI + OR-Tools CP-SAT) + **ALB** (120s timeout, zero NAT Gateway cost) + **CloudWatch Logs & Alarms**.

## Prerequisites
- AWS CLI installed (`brew install awscli`) and authenticated (`aws configure`)
- Docker Desktop running (`docker 29.9.2` already installed)
- Vercel account connected to this GitHub repository

## 1. Bootstrap AWS Infrastructure (Region: `ap-south-1`)

Find your default VPC and two public subnets:
```bash
aws ec2 describe-vpcs --filters Name=isDefault,Values=true --query "Vpcs[0].VpcId" --output text
aws ec2 describe-subnets --filters Name=default-for-az,Values=true --query "Subnets[0:2].SubnetId" --output text
```

Deploy the stack first (creates Cognito, DynamoDB, ECR, ALB, IAM, CloudWatch):
```bash
aws cloudformation deploy \
  --region ap-south-1 \
  --stack-name shaadiseat-prod \
  --template-file infra/cloudformation.yaml \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides \
    VpcId=vpc-XXXX \
    PublicSubnetIds=subnet-AAAA,subnet-BBBB \
    CorsOrigins=https://shaadiseat.vercel.app
```

Capture outputs:
```bash
aws cloudformation describe-stacks --region ap-south-1 --stack-name shaadiseat-prod \
  --query "Stacks[0].Outputs" --output table
```

## 2. Build & Push Docker Image to ECR

```bash
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
ECR_URI="${AWS_ACCOUNT_ID}.dkr.ecr.ap-south-1.amazonaws.com/shaadiseat-api"

aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin "$ECR_URI"
docker build --platform linux/amd64 -t "${ECR_URI}:v1" optimizer/
docker push "${ECR_URI}:v1"
```

## 3. Start ECS Fargate Service

```bash
aws cloudformation deploy \
  --region ap-south-1 \
  --stack-name shaadiseat-prod \
  --template-file infra/cloudformation.yaml \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides \
    VpcId=vpc-XXXX \
    PublicSubnetIds=subnet-AAAA,subnet-BBBB \
    CorsOrigins=https://shaadiseat.vercel.app \
    ContainerImageUri="${ECR_URI}:v1" \
    DesiredCount=1
```

*(Pass `AcmCertificateArn=arn:aws:acm:...` once you attach your custom domain for HTTPS on port 443.)*

## 4. Create First Organizer Account in Cognito

```bash
aws cognito-idp admin-create-user --region ap-south-1 \
  --user-pool-id <CognitoUserPoolId> \
  --username meera@yourdomain.com \
  --user-attributes Name=email,Value=meera@yourdomain.com Name=email_verified,Value=true

aws cognito-idp admin-add-user-to-group --region ap-south-1 \
  --user-pool-id <CognitoUserPoolId> \
  --username meera@yourdomain.com \
  --group-name organizer
```

*(Optional)* Seed sample wedding/guest/venue data into DynamoDB:
```bash
ORGANIZER_SUB=<cognito-sub> AWS_REGION=ap-south-1 DYNAMODB_TABLE_NAME=shaadiseat-app \
  PYTHONPATH=optimizer/src optimizer/.venv/bin/python optimizer/scripts/seed_dynamodb.py
```

## 5. Deploy Frontend to Vercel

1. Import repo in Vercel with **Root Directory** = `frontend`.
2. Add environment variables from `frontend/.env.example`:
   - `VITE_DATA_MODE=aws`
   - `VITE_API_BASE_URL=https://api.<yourdomain>`
   - `VITE_COGNITO_REGION=ap-south-1`
   - `VITE_COGNITO_USER_POOL_ID=<CognitoUserPoolId>`
   - `VITE_COGNITO_CLIENT_ID=<CognitoAppClientId>`
3. `frontend/vercel.json` handles SPA routing for `/invite/:token` and `/organizer?tab=seating`.

## Cost Pause Tip
Set `DesiredCount=0` when not demoing to pause ECS Fargate compute charges immediately.

terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

# Security Group: Only open required ports (22 SSH, 80 HTTP, 443 HTTPS, 30091 NodePort, 6443 K8s internal)
resource "aws_security_group" "boardrent_k8s_sg" {
  name        = "boardrent-k8s-sg"
  description = "Minimal required ports for BoardRent Cloud Kubernetes cluster"

  ingress {
    description = "SSH access"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = [var.allowed_ssh_cidr]
  }

  ingress {
    description = "HTTP public access"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS public access"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "BoardRent Kubernetes NodePort"
    from_port   = 30091
    to_port     = 30091
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "Cluster internal traffic"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    self        = true
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name    = "boardrent-k8s-sg"
    Project = "BoardRent-Cloud"
  }
}

# 3-Node Kubernetes Cluster (1 Control Plane + 2 Workers)
resource "aws_instance" "k8s_nodes" {
  for_each               = toset(["control-plane", "worker-1", "worker-2"])
  ami                    = var.ami_id
  instance_type          = var.instance_type
  key_name               = var.ssh_key_name
  vpc_security_group_ids = [aws_security_group.boardrent_k8s_sg.id]

  root_block_device {
    volume_size = 20
    volume_type = "gp3"
  }

  tags = {
    Name    = "boardrent-${each.key}"
    Role    = each.key
    Project = "BoardRent-Cloud"
  }
}

# Monthly Cost Guardrail Alert
resource "aws_budgets_budget" "boardrent_monthly_alert" {
  name              = "boardrent-monthly-cost-alert"
  budget_type       = "COST"
  limit_amount      = tostring(var.monthly_budget_usd)
  limit_unit        = "USD"
  time_unit         = "MONTHLY"
}

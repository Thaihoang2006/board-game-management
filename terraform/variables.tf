variable "aws_region" {
  description = "AWS Region nearest to Vietnamese users (Singapore or Sydney)"
  type        = string
  default     = "ap-southeast-2"
}

variable "instance_type" {
  description = "Free-tier / low-cost EC2 instance type"
  type        = string
  default     = "t3.small"
}

variable "ami_id" {
  description = "Ubuntu 24.04 LTS AMI ID in chosen region"
  type        = string
  default     = "ami-0186908e2fdeea8f3"
}

variable "ssh_key_name" {
  description = "Existing AWS EC2 Key Pair name"
  type        = string
  default     = "mygarage-k8s"
}

variable "allowed_ssh_cidr" {
  description = "Restricted CIDR allowed for SSH management"
  type        = string
  default     = "0.0.0.0/0"
}

variable "monthly_budget_usd" {
  description = "AWS Budget alert threshold in USD"
  type        = number
  default     = 10
}

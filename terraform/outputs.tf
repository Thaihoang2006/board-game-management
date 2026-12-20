output "node_public_ips" {
  description = "Public IPv4 addresses of the Kubernetes nodes"
  value       = { for k, inst in aws_instance.k8s_nodes : k => inst.public_ip }
}

output "app_urls" {
  description = "Public NodePort URLs once BoardRent is deployed"
  value       = [for inst in aws_instance.k8s_nodes : "http://${inst.public_ip}:30091"]
}

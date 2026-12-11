import React from 'react'

export type StatusType =
  | 'pending'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'draft'
  | 'issued'
  | 'partially_paid'
  | 'paid'
  | 'available'
  | 'maintenance'
  | 'disabled'
  | 'overdue'
  | string

interface StatusBadgeProps {
  status: StatusType
  label?: string
  className?: string
}

const statusConfig: Record<string, { color: string; defaultLabel: string }> = {
  pending: { color: 'bg-yellow-100 text-yellow-800 border-yellow-200', defaultLabel: 'En attente' },
  confirmed: { color: 'bg-blue-100 text-blue-800 border-blue-200', defaultLabel: 'Confirmée' },
  in_progress: { color: 'bg-purple-100 text-purple-800 border-purple-200', defaultLabel: 'En cours' },
  completed: { color: 'bg-green-100 text-green-800 border-green-200', defaultLabel: 'Terminée' },
  cancelled: { color: 'bg-red-100 text-red-800 border-red-200', defaultLabel: 'Annulée' },
  draft: { color: 'bg-gray-100 text-gray-800 border-gray-200', defaultLabel: 'Brouillon' },
  issued: { color: 'bg-blue-100 text-blue-800 border-blue-200', defaultLabel: 'Émise' },
  partially_paid: { color: 'bg-orange-100 text-orange-800 border-orange-200', defaultLabel: 'Partiellement payée' },
  paid: { color: 'bg-green-100 text-green-800 border-green-200', defaultLabel: 'Payée' },
  available: { color: 'bg-green-100 text-green-800 border-green-200', defaultLabel: 'Disponible' },
  maintenance: { color: 'bg-orange-100 text-orange-800 border-orange-200', defaultLabel: 'Maintenance' },
  disabled: { color: 'bg-red-100 text-red-800 border-red-200', defaultLabel: 'Désactivé' },
  overdue: { color: 'bg-red-100 text-red-800 border-red-200', defaultLabel: 'En retard' },
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, label, className = '' }) => {
  const config = statusConfig[status] || {
    color: 'bg-gray-100 text-gray-800 border-gray-200',
    defaultLabel: status,
  }

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${config.color} ${className}`}
    >
      {label || config.defaultLabel}
    </span>
  )
}

export default StatusBadge

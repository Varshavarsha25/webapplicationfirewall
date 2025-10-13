import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Chip,
  Tab,
  Tabs,
} from '@mui/material';
import { DataGrid, GridColDef, GridActionsCellItem } from '@mui/x-data-grid';
import { Add as AddIcon, Delete as DeleteIcon, Block as BlockIcon, CheckCircle as CheckCircleIcon } from '@mui/icons-material';
import { ipListsApi } from '../services/api';
import { useNotification } from '../contexts/NotificationContext';

interface IpEntry {
  id: number;
  ip: string;
  list_type: 'blocked' | 'allowed';
  reason?: string;
  expires_at?: string;
  created_at: string;
  created_by: string;
}

const IpLists: React.FC = () => {
  const [blockedIps, setBlockedIps] = useState<IpEntry[]>([]);
  const [allowedIps, setAllowedIps] = useState<IpEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [formData, setFormData] = useState({
    ip: '',
    listType: 'blocked' as 'blocked' | 'allowed',
    reason: '',
    expiresAt: '',
  });
  const { showError, showSuccess } = useNotification();

  useEffect(() => {
    loadIpLists();
  }, []);

  const loadIpLists = async () => {
    try {
      const [blockedResponse, allowedResponse] = await Promise.all([
        ipListsApi.getIpLists({ type: 'blocked' }),
        ipListsApi.getIpLists({ type: 'allowed' }),
      ]);
      setBlockedIps(blockedResponse.ips);
      setAllowedIps(allowedResponse.ips);
    } catch (error: any) {
      showError('Failed to load IP lists');
    } finally {
      setLoading(false);
    }
  };

  const handleAddIp = () => {
    setFormData({
      ip: '',
      listType: activeTab === 0 ? 'blocked' : 'allowed',
      reason: '',
      expiresAt: '',
    });
    setDialogOpen(true);
  };

  const handleDeleteIp = async (id: number) => {
    if (window.confirm('Are you sure you want to remove this IP?')) {
      try {
        await ipListsApi.removeIp(id);
        showSuccess('IP removed successfully');
        loadIpLists();
      } catch (error: any) {
        showError('Failed to remove IP');
      }
    }
  };

  const handleSaveIp = async () => {
    try {
      await ipListsApi.addIp(formData);
      showSuccess(`IP added to ${formData.listType} list successfully`);
      setDialogOpen(false);
      loadIpLists();
    } catch (error: any) {
      showError('Failed to add IP to list');
    }
  };

  const columns: GridColDef[] = [
    { field: 'ip', headerName: 'IP Address', width: 200 },
    { field: 'reason', headerName: 'Reason', width: 300, flex: 1 },
    {
      field: 'expires_at',
      headerName: 'Expires',
      width: 150,
      renderCell: (params) => (
        params.value ? new Date(params.value).toLocaleDateString() : 'Never'
      ),
    },
    {
      field: 'created_at',
      headerName: 'Added',
      width: 150,
      renderCell: (params) => new Date(params.value).toLocaleDateString(),
    },
    { field: 'created_by', headerName: 'Added By', width: 120 },
    {
      field: 'actions',
      type: 'actions',
      headerName: 'Actions',
      width: 100,
      getActions: (params) => [
        <GridActionsCellItem
          icon={<DeleteIcon />}
          label="Remove"
          onClick={() => handleDeleteIp(params.row.id)}
        />,
      ],
    },
  ];

  return (
    <Box>
      <Box display="flex" justifyContent="space-between" alignItems="center" mb={3}>
        <Typography variant="h4" fontWeight="bold">
          IP Lists Management
        </Typography>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={handleAddIp}
        >
          Add IP
        </Button>
      </Box>

      <Card>
        <CardContent>
          <Tabs value={activeTab} onChange={(_, newValue) => setActiveTab(newValue)} sx={{ mb: 2 }}>
            <Tab 
              label={
                <Box display="flex" alignItems="center" gap={1}>
                  <BlockIcon />
                  Blocked IPs ({blockedIps.length})
                </Box>
              } 
            />
            <Tab 
              label={
                <Box display="flex" alignItems="center" gap={1}>
                  <CheckCircleIcon />
                  Allowed IPs ({allowedIps.length})
                </Box>
              } 
            />
          </Tabs>

          <Box height="600px">
            <DataGrid
              rows={activeTab === 0 ? blockedIps : allowedIps}
              columns={columns}
              loading={loading}
              disableRowSelectionOnClick
              pageSizeOptions={[10, 25, 50]}
              initialState={{
                pagination: { paginationModel: { pageSize: 25 } },
              }}
            />
          </Box>
        </CardContent>
      </Card>

      {/* Add IP Dialog */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add IP to List</DialogTitle>
        <DialogContent>
          <Box display="flex" flexDirection="column" gap={2} pt={1}>
            <TextField
              label="IP Address"
              value={formData.ip}
              onChange={(e) => setFormData({ ...formData, ip: e.target.value })}
              fullWidth
              required
              placeholder="192.168.1.1 or 192.168.1.0/24"
              helperText="Enter IP address or CIDR notation"
            />
            <FormControl fullWidth>
              <InputLabel>List Type</InputLabel>
              <Select
                value={formData.listType}
                label="List Type"
                onChange={(e) => setFormData({ ...formData, listType: e.target.value as 'blocked' | 'allowed' })}
              >
                <MenuItem value="blocked">Blocked (Deny Access)</MenuItem>
                <MenuItem value="allowed">Allowed (Whitelist)</MenuItem>
              </Select>
            </FormControl>
            <TextField
              label="Reason"
              value={formData.reason}
              onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
              fullWidth
              multiline
              rows={2}
              placeholder="Why is this IP being added to the list?"
            />
            <TextField
              label="Expiration Date"
              type="datetime-local"
              value={formData.expiresAt}
              onChange={(e) => setFormData({ ...formData, expiresAt: e.target.value })}
              fullWidth
              InputLabelProps={{ shrink: true }}
              helperText="Leave empty for permanent entry"
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
          <Button onClick={handleSaveIp} variant="contained">
            Add IP
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default IpLists;
import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  Button,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Chip,
  IconButton,
} from '@mui/material';
import { DataGrid, GridColDef } from '@mui/x-data-grid';
import { Download as DownloadIcon, Refresh as RefreshIcon, FilterList as FilterIcon } from '@mui/icons-material';
import { logsApi } from '../services/api';
import { useNotification } from '../contexts/NotificationContext';

interface SecurityLog {
  id: number;
  timestamp: string;
  src_ip: string;
  method: string;
  path: string;
  action: string;
  reason: string;
  score: number;
  matched_rules: string;
  blocked: boolean;
  user_agent: string;
  response_time: number;
}

interface LogFilters {
  ip: string;
  action: string;
  blocked: string;
  startDate: string;
  endDate: string;
}

const Logs: React.FC = () => {
  const [logs, setLogs] = useState<SecurityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [totalCount, setTotalCount] = useState(0);
  const [filters, setFilters] = useState<LogFilters>({
    ip: '',
    action: '',
    blocked: '',
    startDate: '',
    endDate: '',
  });
  const { showNotification } = useNotification();

  const loadLogs = async () => {
    try {
      setLoading(true);
      const response = await logsApi.getLogs({
        page: page + 1,
        limit: pageSize,
        ...filters,
      });
      setLogs(response.data.logs);
      setTotalCount(response.data.total);
    } catch (error) {
      showNotification('Failed to load logs', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [page, pageSize, filters]);

  const exportLogs = async () => {
    try {
      await logsApi.exportLogs(filters);
      showNotification('Logs exported successfully', 'success');
    } catch (error) {
      showNotification('Failed to export logs', 'error');
    }
  };

  const clearFilters = () => {
    setFilters({
      ip: '',
      action: '',
      blocked: '',
      startDate: '',
      endDate: '',
    });
    setPage(0);
  };

  const columns: GridColDef[] = [
    {
      field: 'timestamp',
      headerName: 'Timestamp',
      width: 160,
      valueFormatter: (params: any) => new Date(params.value).toLocaleString(),
    },
    { field: 'src_ip', headerName: 'Source IP', width: 120 },
    { field: 'method', headerName: 'Method', width: 80 },
    { field: 'path', headerName: 'Path', width: 200 },
    {
      field: 'action',
      headerName: 'Action',
      width: 100,
      renderCell: (params) => (
        <Chip
          label={params.value}
          size="small"
          color={
            params.value === 'block'
              ? 'error'
              : params.value === 'allow'
              ? 'success'
              : 'warning'
          }
        />
      ),
    },
    { field: 'reason', headerName: 'Reason', width: 150 },
    {
      field: 'score',
      headerName: 'Score',
      width: 80,
      type: 'number',
    },
    {
      field: 'blocked',
      headerName: 'Blocked',
      width: 80,
      renderCell: (params) => (
        <Chip
          label={params.value ? 'Yes' : 'No'}
          size="small"
          color={params.value ? 'error' : 'success'}
        />
      ),
    },
    { field: 'response_time', headerName: 'Response Time (ms)', width: 140, type: 'number' },
  ];

  return (
    <Box sx={{ p: 3 }}>
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Box>
          <Typography variant="h4" sx={{ fontWeight: 600, mb: 1 }}>
            Security Logs
          </Typography>
          <Typography variant="body2" color="text.secondary">
            View and analyze security events
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 2 }}>
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={loadLogs}
            disabled={loading}
          >
            Refresh
          </Button>
          <Button
            variant="contained"
            startIcon={<DownloadIcon />}
            onClick={exportLogs}
          >
            Export
          </Button>
        </Box>
      </Box>

      {/* Statistics */}
      <Box sx={{ display: 'flex', gap: 2, mb: 3, flexWrap: 'wrap' }}>
        <Card sx={{ flex: 1, minWidth: 200 }}>
          <CardContent sx={{ textAlign: 'center' }}>
            <Typography variant="h3" color="primary">
              {totalCount.toLocaleString()}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Total Logs
            </Typography>
          </CardContent>
        </Card>
        <Card sx={{ flex: 1, minWidth: 200 }}>
          <CardContent sx={{ textAlign: 'center' }}>
            <Typography variant="h3" color="warning.main">
              {logs.filter(log => log.blocked).length}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Blocked Requests
            </Typography>
          </CardContent>
        </Card>
        <Card sx={{ flex: 1, minWidth: 200 }}>
          <CardContent sx={{ textAlign: 'center' }}>
            <Typography variant="h3" color="success.main">
              {logs.filter(log => !log.blocked).length}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Allowed Requests
            </Typography>
          </CardContent>
        </Card>
        <Card sx={{ flex: 1, minWidth: 200 }}>
          <CardContent sx={{ textAlign: 'center' }}>
            <Typography variant="h3" color="info.main">
              {logs.length ? (logs.reduce((sum, log) => sum + log.response_time, 0) / logs.length).toFixed(0) : 0}ms
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Avg Response Time
            </Typography>
          </CardContent>
        </Card>
      </Box>

      {/* Filters */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" sx={{ mb: 2, display: 'flex', alignItems: 'center' }}>
            <FilterIcon sx={{ mr: 1 }} />
            Filters
          </Typography>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            <Box sx={{ flex: '1 1 200px', minWidth: 150 }}>
              <TextField
                label="Source IP"
                value={filters.ip}
                onChange={(e) => setFilters({ ...filters, ip: e.target.value })}
                fullWidth
                size="small"
              />
            </Box>
            <Box sx={{ flex: '1 1 200px', minWidth: 150 }}>
              <FormControl fullWidth size="small">
                <InputLabel>Action</InputLabel>
                <Select
                  value={filters.action}
                  label="Action"
                  onChange={(e) => setFilters({ ...filters, action: e.target.value })}
                >
                  <MenuItem value="">All</MenuItem>
                  <MenuItem value="allow">Allow</MenuItem>
                  <MenuItem value="block">Block</MenuItem>
                  <MenuItem value="throttle">Throttle</MenuItem>
                </Select>
              </FormControl>
            </Box>
            <Box sx={{ flex: '1 1 200px', minWidth: 150 }}>
              <FormControl fullWidth size="small">
                <InputLabel>Blocked</InputLabel>
                <Select
                  value={filters.blocked}
                  label="Blocked"
                  onChange={(e) => setFilters({ ...filters, blocked: e.target.value })}
                >
                  <MenuItem value="">All</MenuItem>
                  <MenuItem value="true">Yes</MenuItem>
                  <MenuItem value="false">No</MenuItem>
                </Select>
              </FormControl>
            </Box>
            <Box sx={{ flex: '1 1 200px', minWidth: 150 }}>
              <TextField
                label="Start Date"
                type="datetime-local"
                value={filters.startDate}
                onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
                fullWidth
                size="small"
                InputLabelProps={{ shrink: true }}
              />
            </Box>
            <Box sx={{ flex: '1 1 200px', minWidth: 150 }}>
              <TextField
                label="End Date"
                type="datetime-local"
                value={filters.endDate}
                onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
                fullWidth
                size="small"
                InputLabelProps={{ shrink: true }}
              />
            </Box>
            <Box sx={{ flex: '0 0 auto' }}>
              <Button
                variant="outlined"
                onClick={clearFilters}
                sx={{ height: '40px', whiteSpace: 'nowrap' }}
              >
                Clear Filters
              </Button>
            </Box>
          </Box>
        </CardContent>
      </Card>

      {/* Logs Table */}
      <Card>
        <CardContent>
          <Box height="600px">
            <DataGrid
              rows={logs}
              columns={columns}
              loading={loading}
              pagination
              paginationMode="server"
              rowCount={totalCount}
              initialState={{
                pagination: {
                  paginationModel: { page, pageSize }
                }
              }}
              onPaginationModelChange={(model) => {
                setPage(model.page);
                setPageSize(model.pageSize);
              }}
              pageSizeOptions={[10, 25, 50, 100]}
              sx={{
                '& .MuiDataGrid-cell': {
                  borderBottom: '1px solid #f0f0f0',
                },
                '& .MuiDataGrid-columnHeaders': {
                  backgroundColor: '#f8f9fa',
                  borderBottom: '2px solid #e0e0e0',
                },
                '& .MuiDataGrid-row:hover': {
                  backgroundColor: '#f5f5f5',
                },
              }}
            />
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
};

export default Logs;
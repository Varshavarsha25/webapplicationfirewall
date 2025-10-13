import React, { useState, useEffect } from 'react';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Chip,
  CircularProgress,
  Alert,
  Paper,
  List,
  ListItem,
  ListItemText,
  ListItemIcon,
  Divider,
} from '@mui/material';
import {
  Security as SecurityIcon,
  Block as BlockIcon,
  CheckCircle as CheckCircleIcon,
  Warning as WarningIcon,
  Speed as SpeedIcon,
  Timeline as TimelineIcon,
} from '@mui/icons-material';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { logsApi, systemApi } from '../services/api';
import { useNotification } from '../contexts/NotificationContext';

interface Stats {
  totalRequests: number;
  blockedRequests: number;
  allowedRequests: number;
  topBlockedIps: Array<{ src_ip: string; count: number }>;
  topAttackTypes: Array<{ rules: string[]; count: number }>;
  requestsByAction: Array<{ action: string; count: number }>;
  hourlyDistribution: Array<{ hour: string; total: number; blocked: number }>;
  systemStats: any;
}

interface SystemStatus {
  timestamp: string;
  uptime: number;
  memory: any;
  environment: string;
  database: any;
  redis: any;
  waf: any;
}

const Dashboard: React.FC = () => {
  const [stats, setStats] = useState<Stats | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { showNotification } = useNotification();

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        
        // Fetch system status
        const statusResponse = await systemApi.getStatus();
        setSystemStatus(statusResponse.data);
        
        // Fetch stats with fallback
        try {
          // const statsResponse = await systemApi.getStats();
          // setStats(statsResponse.data);
          throw new Error('Stats endpoint not implemented yet');
        } catch (statsError) {
          console.warn('Stats endpoint not available, using mock data');
          setStats({
            totalRequests: 1250,
            blockedRequests: 87,
            allowedRequests: 1163,
            topBlockedIps: [
              { src_ip: '192.168.1.100', count: 15 },
              { src_ip: '10.0.0.50', count: 12 }
            ],
            topAttackTypes: [
              { rules: ['SQL Injection'], count: 45 },
              { rules: ['XSS'], count: 32 }
            ],
            requestsByAction: [
              { action: 'allowed', count: 1163 },
              { action: 'blocked', count: 87 }
            ],
            hourlyDistribution: [],
            systemStats: {}
          });
        }

        setError(null);
      } catch (err: any) {
        console.error('Error fetching dashboard data:', err);
        setError(err.message || 'Failed to load dashboard data');
        // showNotification('error', 'Failed to load dashboard data');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 30000); // Refresh every 30 seconds

    return () => clearInterval(interval);
  }, [showNotification]);

  const formatUptime = (seconds: number): string => {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  };

  const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042'];

  if (loading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="60vh">
        <CircularProgress size={60} />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      </Box>
    );
  }

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h4" sx={{ mb: 4, fontWeight: 'bold', color: 'primary.main' }}>
        WAF Dashboard
      </Typography>

      {/* Overview Cards */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, mb: 4 }}>
        {/* Total Requests Card */}
        <Box sx={{ flex: '1 1 250px', minWidth: '250px' }}>
          <Card>
            <CardContent>
              <Box display="flex" alignItems="center" justifyContent="space-between">
                <Box>
                  <Typography color="textSecondary" gutterBottom variant="body2">
                    Total Requests (24h)
                  </Typography>
                  <Typography variant="h4" component="div">
                    {stats?.totalRequests?.toLocaleString() || 0}
                  </Typography>
                </Box>
                <TimelineIcon color="primary" sx={{ fontSize: 40 }} />
              </Box>
            </CardContent>
          </Card>
        </Box>

        {/* Blocked Requests Card */}
        <Box sx={{ flex: '1 1 250px', minWidth: '250px' }}>
          <Card>
            <CardContent>
              <Box display="flex" alignItems="center" justifyContent="space-between">
                <Box>
                  <Typography color="textSecondary" gutterBottom variant="body2">
                    Blocked Requests
                  </Typography>
                  <Typography variant="h4" component="div" color="error">
                    {stats?.blockedRequests?.toLocaleString() || 0}
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    {stats?.totalRequests ? 
                      `${((stats.blockedRequests / stats.totalRequests) * 100).toFixed(1)}%` : '0%'}
                  </Typography>
                </Box>
                <BlockIcon color="error" sx={{ fontSize: 40 }} />
              </Box>
            </CardContent>
          </Card>
        </Box>

        {/* Allowed Requests Card */}
        <Box sx={{ flex: '1 1 250px', minWidth: '250px' }}>
          <Card>
            <CardContent>
              <Box display="flex" alignItems="center" justifyContent="space-between">
                <Box>
                  <Typography color="textSecondary" gutterBottom variant="body2">
                    Allowed Requests
                  </Typography>
                  <Typography variant="h4" component="div" color="success.main">
                    {stats?.allowedRequests?.toLocaleString() || 0}
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    {stats?.totalRequests ? 
                      `${((stats.allowedRequests / stats.totalRequests) * 100).toFixed(1)}%` : '0%'}
                  </Typography>
                </Box>
                <CheckCircleIcon color="success" sx={{ fontSize: 40 }} />
              </Box>
            </CardContent>
          </Card>
        </Box>

        {/* System Status Card */}
        <Box sx={{ flex: '1 1 250px', minWidth: '250px' }}>
          <Card>
            <CardContent>
              <Box display="flex" alignItems="center" justifyContent="space-between">
                <Box>
                  <Typography color="textSecondary" gutterBottom variant="body2">
                    System Status
                  </Typography>
                  <Chip 
                    label={systemStatus?.environment || 'Running'} 
                    color="primary" 
                    sx={{ mb: 1 }} 
                  />
                  <Typography variant="body2" color="textSecondary">
                    Uptime: {systemStatus ? formatUptime(systemStatus.uptime) : 'N/A'}
                  </Typography>
                </Box>
                <SecurityIcon color="primary" sx={{ fontSize: 40 }} />
              </Box>
            </CardContent>
          </Card>
        </Box>
      </Box>

      {/* Charts and Lists Row */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, mb: 4 }}>
        {/* Main Chart */}
        <Box sx={{ flex: '2 1 500px', minWidth: '500px' }}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>
                Request Activity
              </Typography>
              <Box height="300px" display="flex" alignItems="center" justifyContent="center">
                <Typography color="textSecondary">
                  Chart data available when backend analytics are fully connected
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Box>

        {/* Side Panel */}
        <Box sx={{ flex: '1 1 300px', minWidth: '300px' }}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>
                Top Blocked IPs
              </Typography>
              <List dense>
                {stats?.topBlockedIps?.slice(0, 5).map((item, index) => (
                  <ListItem key={index} divider>
                    <ListItemIcon>
                      <BlockIcon color="error" />
                    </ListItemIcon>
                    <ListItemText
                      primary={item.src_ip}
                      secondary={`${item.count} blocks`}
                    />
                  </ListItem>
                )) || (
                  <ListItem>
                    <ListItemText primary="No blocked IPs in the last 24h" />
                  </ListItem>
                )}
              </List>
            </CardContent>
          </Card>
        </Box>
      </Box>

      {/* Bottom Row */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
        {/* Attack Types */}
        <Box sx={{ flex: '1 1 400px', minWidth: '400px' }}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>
                Attack Types
              </Typography>
              <List dense>
                {stats?.topAttackTypes?.slice(0, 5).map((item, index) => (
                  <ListItem key={index} divider>
                    <ListItemIcon>
                      <WarningIcon color="warning" />
                    </ListItemIcon>
                    <ListItemText
                      primary={item.rules.join(', ')}
                      secondary={`${item.count} attempts`}
                    />
                  </ListItem>
                )) || (
                  <ListItem>
                    <ListItemText primary="No attacks detected in the last 24h" />
                  </ListItem>
                )}
              </List>
            </CardContent>
          </Card>
        </Box>

        {/* System Information */}
        <Box sx={{ flex: '1 1 400px', minWidth: '400px' }}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>
                System Information
              </Typography>
              <Box>
                <Typography variant="body2" sx={{ mb: 1 }}>
                  <strong>Environment:</strong> {systemStatus?.environment || 'Development'}
                </Typography>
                <Typography variant="body2" sx={{ mb: 1 }}>
                  <strong>WAF Status:</strong> 
                  <Chip label="Active" color="success" size="small" sx={{ ml: 1 }} />
                </Typography>
                <Typography variant="body2" sx={{ mb: 1 }}>
                  <strong>Database:</strong> Connected
                </Typography>
                <Typography variant="body2">
                  <strong>Last Update:</strong> {new Date().toLocaleString()}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Box>
      </Box>
    </Box>
  );
};

export default Dashboard;
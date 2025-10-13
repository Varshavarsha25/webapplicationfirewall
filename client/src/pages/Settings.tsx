import React, { useState } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Button,
  Alert,
  Divider,
} from '@mui/material';
import { Save as SaveIcon } from '@mui/icons-material';
import { useAuth } from '../contexts/AuthContext';
import { authApi, systemApi } from '../services/api';
import { useNotification } from '../contexts/NotificationContext';

const Settings: React.FC = () => {
  const { user } = useAuth();
  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [loading, setLoading] = useState(false);
  const { showError, showSuccess } = useNotification();

  const handleChangePassword = async () => {
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      showError('New passwords do not match');
      return;
    }

    if (passwordData.newPassword.length < 6) {
      showError('New password must be at least 6 characters long');
      return;
    }

    setLoading(true);
    try {
      await authApi.changePassword(passwordData.currentPassword, passwordData.newPassword);
      showSuccess('Password changed successfully');
      setPasswordData({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      });
    } catch (error: any) {
      showError('Failed to change password');
    } finally {
      setLoading(false);
    }
  };

  const handleClearCache = async (cacheType: string) => {
    try {
      await systemApi.clearCache(cacheType);
      showSuccess(`${cacheType} cache cleared successfully`);
    } catch (error: any) {
      showError(`Failed to clear ${cacheType} cache`);
    }
  };

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h4" sx={{ mb: 3, fontWeight: 'bold' }}>
        Settings
      </Typography>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {/* User Profile and Password Change */}
        <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          <Box sx={{ flex: '1 1 400px', minWidth: 300 }}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 3 }}>
                  User Profile
                </Typography>
                
                <Box display="flex" flexDirection="column" gap={2}>
                  <TextField
                    label="Username"
                    value={user?.username || ''}
                    disabled
                    fullWidth
                  />
                  <TextField
                    label="Email"
                    value={user?.email || ''}
                    disabled
                    fullWidth
                  />
                  <TextField
                    label="Created At"
                    value={user?.created_at ? new Date(user.created_at).toLocaleString() : ''}
                    disabled
                    fullWidth
                  />
                  <TextField
                    label="Last Login"
                    value={user?.last_login ? new Date(user.last_login).toLocaleString() : 'Never'}
                    disabled
                    fullWidth
                  />
                </Box>
              </CardContent>
            </Card>
          </Box>

          {/* Change Password */}
          <Box sx={{ flex: '1 1 400px', minWidth: 300 }}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 3 }}>
                  Change Password
                </Typography>
                
                <Box display="flex" flexDirection="column" gap={2}>
                  <TextField
                    label="Current Password"
                    type="password"
                    value={passwordData.currentPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                    fullWidth
                  />
                  <TextField
                    label="New Password"
                    type="password"
                    value={passwordData.newPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                    fullWidth
                    helperText="Minimum 6 characters"
                  />
                  <TextField
                    label="Confirm New Password"
                    type="password"
                    value={passwordData.confirmPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                    fullWidth
                  />
                  <Button
                    variant="contained"
                    startIcon={<SaveIcon />}
                    onClick={handleChangePassword}
                    disabled={loading || !passwordData.currentPassword || !passwordData.newPassword || !passwordData.confirmPassword}
                    fullWidth
                  >
                    Change Password
                  </Button>
                </Box>
              </CardContent>
            </Card>
          </Box>
        </Box>

        {/* System Administration */}
        <Box>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 3 }}>
                System Administration
              </Typography>
              
              <Alert severity="info" sx={{ mb: 3 }}>
                These actions will affect the WAF system performance and should be used carefully
              </Alert>

              <Box display="flex" flexDirection="column" gap={2}>
                <Box>
                  <Typography variant="subtitle1" sx={{ mb: 1 }}>
                    Cache Management
                  </Typography>
                  <Box display="flex" gap={2} flexWrap="wrap">
                    <Button
                      variant="outlined"
                      onClick={() => handleClearCache('rules')}
                    >
                      Clear Rules Cache
                    </Button>
                    <Button
                      variant="outlined"
                      onClick={() => handleClearCache('ips')}
                    >
                      Clear IP Lists Cache
                    </Button>
                    <Button
                      variant="outlined"
                      onClick={() => handleClearCache('all')}
                      color="warning"
                    >
                      Clear All Caches
                    </Button>
                  </Box>
                </Box>

                <Divider />

                <Box>
                  <Typography variant="subtitle1" sx={{ mb: 1 }}>
                    WAF Configuration
                  </Typography>
                  <Alert severity="warning">
                    WAF configuration changes require server restart and should be done through environment variables
                  </Alert>
                </Box>
              </Box>
            </CardContent>
          </Card>
        </Box>
      </Box>
    </Box>
  );
};

export default Settings;
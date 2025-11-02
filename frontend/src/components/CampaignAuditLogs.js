import React, { useState, useEffect } from 'react';
import { Collapse, Timeline, Button, Modal, Spin, Tag, Tooltip } from 'antd';
import { HistoryOutlined, ReloadOutlined } from '@ant-design/icons';
import axiosInstance from '../utils/axios';
import moment from 'moment';

const { Panel } = Collapse;

const CampaignAuditLogs = ({ campaignId, campaignName }) => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isFullHistoryVisible, setIsFullHistoryVisible] = useState(false);
  const [fullHistoryLogs, setFullHistoryLogs] = useState([]);
  const [fullHistoryLoading, setFullHistoryLoading] = useState(false);

  // Fetch recent logs (5 most recent)
  const fetchRecentLogs = async () => {
    try {
      setLoading(true);
      const response = await axiosInstance.get(`/api/email-campaigns/${campaignId}/logs?limit=5`);
      setLogs(response.data.logs || []);
    } catch (error) {
      console.error('❌ Error fetching recent logs:', error);
      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  // Fetch all logs for full history modal
  const fetchAllLogs = async () => {
    try {
      setFullHistoryLoading(true);
      const response = await axiosInstance.get(`/api/email-campaigns/${campaignId}/logs/all`);
      setFullHistoryLogs(response.data.logs || []);
    } catch (error) {
      console.error('❌ Error fetching all logs:', error);
      setFullHistoryLogs([]);
    } finally {
      setFullHistoryLoading(false);
    }
  };

  // Show full history modal
  const showFullHistory = () => {
    setIsFullHistoryVisible(true);
    fetchAllLogs();
  };

  // Format timestamp for display
  const formatTimestamp = (timestamp) => {
    if (!timestamp) return 'Unknown time';
    
    let date;
    if (timestamp._seconds) {
      date = new Date(timestamp._seconds * 1000);
    } else if (timestamp.seconds) {
      date = new Date(timestamp.seconds * 1000);
    } else if (timestamp.toDate) {
      date = timestamp.toDate();
    } else {
      date = new Date(timestamp);
    }
    
    return moment(date).format('MMM DD, YYYY h:mm A');
  };

  // Get log type display info
  const getLogTypeDisplay = (type) => {
    const displays = {
      'created': { icon: '🆕', color: '#52c41a', label: 'Created' },
      'status_updated': { icon: '📊', color: '#1890ff', label: 'Status Updated' },
      'recipients_updated': { icon: '📧', color: '#722ed1', label: 'Recipients Updated' },
      'webhook_triggered': { icon: '🔗', color: '#fa8c16', label: 'Webhook Triggered' },
      'run_started': { icon: '🚀', color: '#13c2c2', label: 'Run Started' },
      'run_paused': { icon: '⏸️', color: '#faad14', label: 'Run Paused' },
      'run_completed': { icon: '✅', color: '#52c41a', label: 'Run Completed' },
      'payment_updated': { icon: '💳', color: '#eb2f96', label: 'Payment Updated' },
      'deleted': { icon: '🗑️', color: '#f5222d', label: 'Deleted' },
      'error': { icon: '❌', color: '#f5222d', label: 'Error' }
    };
    
    return displays[type] || { icon: '📝', color: '#666', label: 'Unknown' };
  };

  // Get source display info
  const getSourceDisplay = (source) => {
    const displays = {
      'frontend': { label: 'User Action', color: '#1890ff' },
      'webhook': { label: 'Webhook', color: '#fa8c16' },
      'system': { label: 'System', color: '#666' },
      'make_com': { label: 'Make.com', color: '#722ed1' },
      'cron': { label: 'Scheduled', color: '#13c2c2' }
    };
    
    return displays[source] || { label: 'Unknown', color: '#666' };
  };

  // Load logs when component mounts
  useEffect(() => {
    if (campaignId) {
      fetchRecentLogs();
    }
  }, [campaignId]);

  return (
    <div>
      <Collapse ghost>
        <Panel
          header={
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <HistoryOutlined />
              <span>Activity Log ({logs.length} recent entries)</span>
              <Button 
                type="text" 
                size="small" 
                icon={<ReloadOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  fetchRecentLogs();
                }}
                loading={loading}
              />
            </div>
          }
          key="logs"
        >
          <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
            {loading ? (
              <div style={{ textAlign: 'center', padding: '20px' }}>
                <Spin />
              </div>
            ) : logs.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#666', padding: '20px' }}>
                No activity logs found for this campaign
              </div>
            ) : (
              <div>
                <Timeline>
                  {logs.map((log) => {
                    const typeDisplay = getLogTypeDisplay(log.type);
                    const sourceDisplay = getSourceDisplay(log.metadata?.source);
                    
                    return (
                      <Timeline.Item
                        key={log.id}
                        dot={<span style={{ fontSize: '14px' }}>{typeDisplay.icon}</span>}
                        color={typeDisplay.color}
                      >
                        <div style={{ marginTop: '-4px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                            <Tag color={typeDisplay.color} style={{ margin: 0, fontSize: '11px' }}>
                              {typeDisplay.label}
                            </Tag>
                            <Tag color={sourceDisplay.color} style={{ margin: 0, fontSize: '10px' }}>
                              {sourceDisplay.label}
                            </Tag>
                            <span style={{ color: '#666', fontSize: '11px', marginLeft: 'auto' }}>
                              {formatTimestamp(log.timestamp)}
                            </span>
                          </div>
                          <div style={{ color: '#333', fontSize: '13px' }}>
                            {log.message}
                          </div>
                          {log.metadata && Object.keys(log.metadata).length > 1 && (
                            <div style={{ marginTop: '4px', fontSize: '11px', color: '#666' }}>
                              {Object.entries(log.metadata)
                                .filter(([key]) => !['source', 'updatedBy', 'collection'].includes(key))
                                .map(([key, value]) => (
                                  <span key={key} style={{ marginRight: '12px' }}>
                                    <strong>{key}:</strong> {String(value)}
                                  </span>
                                ))
                              }
                            </div>
                          )}
                        </div>
                      </Timeline.Item>
                    );
                  })}
                </Timeline>
                
                {logs.length >= 5 && (
                  <div style={{ textAlign: 'center', marginTop: '16px' }}>
                    <Button type="link" onClick={showFullHistory}>
                      View Full History
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </Panel>
      </Collapse>

      {/* Full History Modal */}
      <Modal
        title={`Complete Activity History - ${campaignName}`}
        visible={isFullHistoryVisible}
        onCancel={() => setIsFullHistoryVisible(false)}
        width={800}
        footer={[
          <Button key="close" onClick={() => setIsFullHistoryVisible(false)}>
            Close
          </Button>
        ]}
      >
        <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
          {fullHistoryLoading ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <Spin size="large" />
              <div style={{ marginTop: '16px' }}>Loading complete history...</div>
            </div>
          ) : fullHistoryLogs.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#666', padding: '40px' }}>
              No activity logs found for this campaign
            </div>
          ) : (
            <Timeline>
              {fullHistoryLogs.map((log) => {
                const typeDisplay = getLogTypeDisplay(log.type);
                const sourceDisplay = getSourceDisplay(log.metadata?.source);
                
                return (
                  <Timeline.Item
                    key={log.id}
                    dot={<span style={{ fontSize: '14px' }}>{typeDisplay.icon}</span>}
                    color={typeDisplay.color}
                  >
                    <div style={{ marginTop: '-4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <Tag color={typeDisplay.color} style={{ margin: 0 }}>
                          {typeDisplay.label}
                        </Tag>
                        <Tag color={sourceDisplay.color} style={{ margin: 0, fontSize: '11px' }}>
                          {sourceDisplay.label}
                        </Tag>
                        <span style={{ color: '#666', fontSize: '12px', marginLeft: 'auto' }}>
                          {formatTimestamp(log.timestamp)}
                        </span>
                      </div>
                      <div style={{ color: '#333' }}>
                        {log.message}
                      </div>
                      {log.metadata && Object.keys(log.metadata).length > 1 && (
                        <div style={{ marginTop: '8px', fontSize: '12px', color: '#666', background: '#f5f5f5', padding: '8px', borderRadius: '4px' }}>
                          <strong>Details:</strong>
                          <div style={{ marginTop: '4px' }}>
                            {Object.entries(log.metadata)
                              .filter(([key]) => !['source', 'updatedBy', 'collection'].includes(key))
                              .map(([key, value]) => (
                                <div key={key}>
                                  <strong>{key}:</strong> {JSON.stringify(value)}
                                </div>
                              ))
                            }
                          </div>
                        </div>
                      )}
                    </div>
                  </Timeline.Item>
                );
              })}
            </Timeline>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default CampaignAuditLogs;